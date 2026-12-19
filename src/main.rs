//! SunTeam mini-site — fast Rust base.
//!
//! Design goals:
//!   * Everything the browser needs is loaded into memory once at startup.
//!   * Text assets (HTML/CSS/JS/SVG) are pre-compressed with Brotli + Gzip,
//!     so each request is just a memory copy + headers (no per-request zipping,
//!     no disk I/O).
//!   * Strong ETags per encoding → repeat visits get tiny `304 Not Modified`.
//!   * Small JSON API (`/api/health`, `/api/plan`, `/api/calc`) implemented in Rust.
//!   * The site still works as plain static files (file:// or any web server);
//!     this binary is the fast serving base.

use std::collections::HashMap;
use std::env;
use std::fs;
use std::io::Write;
use std::net::SocketAddr;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Instant;

use axum::body::{Body, Bytes};
use axum::extract::{Path as AxumPath, State};
use axum::http::header::{
    ACCEPT_ENCODING, CACHE_CONTROL, CONTENT_ENCODING, CONTENT_LENGTH, CONTENT_TYPE, ETAG,
    IF_NONE_MATCH, VARY,
};
use axum::http::{HeaderMap, Method, Response, StatusCode, Uri};
use axum::routing::get;
use axum::Router;
use tokio::net::TcpListener;

const VERSION: &str = env!("CARGO_PKG_VERSION");
const PLAN_BANDS: [u32; 4] = [10, 13, 19, 25];
const BV_MIN: u64 = 500_000;
const BV_MAX: u64 = 10_000_000;

/// One in-memory web asset with all of its pre-compressed representations.
struct Asset {
    content_type: &'static str,
    cache_control: &'static str,
    identity: Bytes,
    brotli: Option<Bytes>,
    gzip: Option<Bytes>,
    /// Stable content hash; the ETag is `"<hash>-<encoding>"`.
    hash: u64,
}

impl Asset {
    fn encoded_size(&self) -> usize {
        self.identity.len()
            + self.brotli.as_ref().map_or(0, |b| b.len())
            + self.gzip.as_ref().map_or(0, |b| b.len())
    }
}

struct AppState {
    assets: HashMap<String, Asset>,
    started: Instant,
    startup_ms: u128,
}

fn main() {
    let site_dir = env::var("SITE_DIR")
        .map(PathBuf::from)
        .unwrap_or_else(|_| PathBuf::from("."));
    let site_dir = fs::canonicalize(&site_dir).unwrap_or(site_dir);
    let host = env::var("HOST").unwrap_or_else(|_| "127.0.0.1".to_string());
    let port: u16 = env::var("PORT")
        .ok()
        .and_then(|p| p.parse().ok())
        .unwrap_or(8080);

    let t0 = Instant::now();
    let assets = match load_assets(&site_dir) {
        Ok(a) => a,
        Err(e) => {
            eprintln!("sunteam-base: cannot load site from {}: {e}", site_dir.display());
            eprintln!("hint: run from the project folder (where index.html lives) or set SITE_DIR.");
            std::process::exit(1);
        }
    };

    let raw_total: usize = assets.values().map(|a| a.identity.len()).sum();
    let mem_total: usize = assets.values().map(|a| a.encoded_size()).sum();
    let compressed_text: usize = assets
        .values()
        .filter(|a| a.brotli.is_some())
        .count();
    let startup_ms = t0.elapsed().as_millis();

    let state = Arc::new(AppState {
        assets,
        started: Instant::now(),
        startup_ms,
    });

    let rt = match tokio::runtime::Builder::new_multi_thread()
        .enable_all()
        .build()
    {
        Ok(rt) => rt,
        Err(e) => {
            eprintln!("sunteam-base: failed to start async runtime: {e}");
            std::process::exit(1);
        }
    };

    rt.block_on(async move {
        let app = build_router(state.clone());

        let addr = format!("{host}:{port}");
        let listener = match TcpListener::bind(&addr).await {
            Ok(l) => l,
            Err(e) => {
                eprintln!("sunteam-base: cannot bind {addr}: {e}");
                std::process::exit(1);
            }
        };
        let local = listener
            .local_addr()
            .unwrap_or_else(|_| SocketAddr::from(([127, 0, 0, 1], port)));

        println!();
        println!("  SunTeam Rust base v{VERSION}");
        println!("  site     {}", site_dir.display());
        println!("  url      http://{local}");
        println!(
            "  memory   {} assets ({} compressed) · {:.1} KB raw → {:.1} KB cached in RAM",
            state.assets.len(),
            compressed_text,
            raw_total as f64 / 1024.0,
            mem_total as f64 / 1024.0
        );
        println!("  ready    {} ms · API: /api/health /api/plan /api/calc", state.startup_ms);
        println!("  stop     Ctrl+C");
        println!();

        if let Err(e) = axum::serve(listener, app)
            .with_graceful_shutdown(shutdown_signal())
            .await
        {
            eprintln!("sunteam-base: server error: {e}");
        }
    });
}

fn build_router(state: Arc<AppState>) -> Router {
    Router::new()
        .route("/", get(index_handler))
        .route("/index.html", get(index_handler))
        .route("/assets/{*path}", get(asset_handler))
        .route("/api/health", get(api_health))
        .route("/api/plan", get(api_plan))
        .route("/api/calc", get(api_calc))
        .route("/favicon.ico", get(favicon_handler))
        .route("/robots.txt", get(robots_handler))
        .method_not_allowed_fallback(method_not_allowed)
        .fallback(not_found)
        .with_state(state)
}

async fn shutdown_signal() {
    let _ = tokio::signal::ctrl_c().await;
}

// ===========================================================================
// Startup: load + pre-compress everything once
// ===========================================================================

fn load_assets(site_dir: &Path) -> Result<HashMap<String, Asset>, String> {
    let index_path = site_dir.join("index.html");
    let index = fs::read(&index_path)
        .map_err(|e| format!("cannot read {}: {e}", index_path.display()))?;
    let mut assets = HashMap::new();
    assets.insert(
        "index.html".to_string(),
        build_asset(index, "text/html; charset=utf-8", "no-cache"),
    );

    let assets_dir = site_dir.join("assets");
    if assets_dir.is_dir() {
        collect_dir(&assets_dir, "assets", &mut assets)?;
    }
    Ok(assets)
}

fn collect_dir(dir: &Path, prefix: &str, assets: &mut HashMap<String, Asset>) -> Result<(), String> {
    let entries = fs::read_dir(dir).map_err(|e| format!("cannot read {}: {e}", dir.display()))?;
    for entry in entries.flatten() {
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        if name.starts_with('.') {
            continue;
        }
        if path.is_dir() {
            let key = format!("{prefix}/{name}");
            collect_dir(&path, &key, assets)?;
        } else if path.is_file() {
            let key = format!("{prefix}/{name}");
            let data = fs::read(&path).map_err(|e| format!("cannot read {}: {e}", path.display()))?;
            let (ct, cache) = classify(&name);
            assets.insert(key, build_asset(data, ct, cache));
        }
    }
    Ok(())
}

fn build_asset(data: Vec<u8>, content_type: &'static str, cache_control: &'static str) -> Asset {
    let compressible = content_type.starts_with("text/")
        || content_type.contains("javascript")
        || content_type.contains("json")
        || content_type.contains("svg")
        || content_type.contains("xml");

    let (brotli, gzip) = if compressible && data.len() > 512 {
        (compress_brotli(&data), compress_gzip(&data))
    } else {
        (None, None)
    };

    Asset {
        content_type,
        cache_control,
        hash: hash64(&data),
        identity: Bytes::from(data),
        brotli: brotli.map(Bytes::from),
        gzip: gzip.map(Bytes::from),
    }
}

fn classify(name: &str) -> (&'static str, &'static str) {
    let ext = name.rsplit('.').next().unwrap_or("").to_ascii_lowercase();
    let is_font_or_image = matches!(
        ext.as_str(),
        "png" | "jpg" | "jpeg" | "webp" | "gif" | "ico" | "woff2" | "woff" | "ttf" | "otf" | "mp4" | "webm" | "avif"
    );
    let ct = match ext.as_str() {
        "html" | "htm" => "text/html; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "js" | "mjs" => "text/javascript; charset=utf-8",
        "json" => "application/json; charset=utf-8",
        "svg" => "image/svg+xml; charset=utf-8",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "gif" => "image/gif",
        "ico" => "image/x-icon",
        "woff2" => "font/woff2",
        "woff" => "font/woff",
        "ttf" => "font/ttf",
        "otf" => "font/otf",
        "pdf" => "application/pdf",
        "txt" | "xml" => "text/plain; charset=utf-8",
        "map" => "application/json; charset=utf-8",
        _ => "application/octet-stream",
    };
    // Fonts and images never change during a visit; pages/CSS/JS revalidate cheaply via ETag.
    let cache = if is_font_or_image {
        "public, max-age=604800"
    } else {
        "public, max-age=3600, must-revalidate"
    };
    (ct, cache)
}

fn compress_brotli(data: &[u8]) -> Option<Vec<u8>> {
    let mut out = Vec::new();
    {
        // quality 5 + 4 KiB buffer: fast startup, near-max ratio for text assets
        let mut writer = brotli::CompressorWriter::new(&mut out, 4096, 5, 22);
        writer.write_all(data).ok()?;
    }
    if out.len() + 32 < data.len() {
        Some(out)
    } else {
        None
    }
}

fn compress_gzip(data: &[u8]) -> Option<Vec<u8>> {
    let mut enc = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::new(6));
    enc.write_all(data).ok()?;
    let out = enc.finish().ok()?;
    if out.len() + 32 < data.len() {
        Some(out)
    } else {
        None
    }
}

fn hash64(data: &[u8]) -> u64 {
    // FNV-1a: tiny, deterministic, dependency-free content fingerprint.
    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    for &b in data {
        h ^= b as u64;
        h = h.wrapping_mul(0x0000_0100_0000_01b3);
    }
    h
}

// ===========================================================================
// Static handlers
// ===========================================================================

async fn index_handler(
    State(st): State<Arc<AppState>>,
    headers: HeaderMap,
) -> Response<Body> {
    serve_asset(&st, "index.html", &headers)
}

async fn asset_handler(
    State(st): State<Arc<AppState>>,
    AxumPath(path): AxumPath<String>,
    headers: HeaderMap,
) -> Response<Body> {
    let clean = path.trim_start_matches('/');
    // Whitelist characters: blocks traversal and odd encodings outright.
    let safe = !clean.is_empty()
        && clean.len() <= 200
        && !clean.contains("..")
        && !clean.contains('\\')
        && clean
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'/' | b'.' | b'-' | b'_'));
    if !safe {
        return not_found_response();
    }
    serve_asset(&st, &format!("assets/{clean}"), &headers)
}

fn serve_asset(st: &AppState, key: &str, headers: &HeaderMap) -> Response<Body> {
    let Some(asset) = st.assets.get(key) else {
        return not_found_response();
    };

    let encoding = pick_encoding(headers, asset);
    let (body, tag) = match encoding {
        "br" => (asset.brotli.as_ref().unwrap_or(&asset.identity), "br"),
        "gzip" => (asset.gzip.as_ref().unwrap_or(&asset.identity), "gz"),
        _ => (&asset.identity, "id"),
    };
    let etag = format!("\"{:016x}-{tag}\"", asset.hash);

    let mut builder = Response::builder()
        .header(CONTENT_TYPE, asset.content_type)
        .header(CACHE_CONTROL, asset.cache_control)
        .header(ETAG, etag.as_str())
        .header(VARY, "Accept-Encoding")
        .header("x-content-type-options", "nosniff")
        .header("referrer-policy", "strict-origin-when-cross-origin")
        .header("server", "sunteam-rust");

    if encoding != "id" {
        builder = builder.header(CONTENT_ENCODING, encoding);
    }

    if etag_matches(headers, &etag) {
        return builder
            .status(StatusCode::NOT_MODIFIED)
            .body(Body::empty())
            .unwrap_or_else(|_| empty_500());
    }

    builder
        .header(CONTENT_LENGTH, body.len())
        .body(Body::from(body.clone()))
        .unwrap_or_else(|_| empty_500())
}

fn pick_encoding(headers: &HeaderMap, asset: &Asset) -> &'static str {
    let Some(raw) = headers.get(ACCEPT_ENCODING).and_then(|v| v.to_str().ok()) else {
        return "id";
    };
    let mut br_q: Option<f32> = None;
    let mut gz_q: Option<f32> = None;
    let mut star_q: Option<f32> = None;
    for part in raw.split(',') {
        let mut pieces = part.trim().split(';');
        let name = pieces.next().unwrap_or("").trim().to_ascii_lowercase();
        let mut q = 1.0_f32;
        for p in pieces {
            let p = p.trim();
            if let Some(v) = p.strip_prefix("q=") {
                q = v.parse().unwrap_or(0.0);
            }
        }
        match name.as_str() {
            "br" => br_q = Some(q),
            "gzip" => gz_q = Some(q),
            "*" => star_q = Some(q),
            _ => {}
        }
    }
    let bq = br_q.or(star_q).unwrap_or(0.0);
    let gq = gz_q.or(star_q).unwrap_or(0.0);
    // Brotli wins ties; fall back to gzip and finally identity.
    if asset.brotli.is_some() && bq > 0.0 && bq >= gq {
        "br"
    } else if asset.gzip.is_some() && gq > 0.0 {
        "gzip"
    } else {
        "id"
    }
}

fn etag_matches(headers: &HeaderMap, etag: &str) -> bool {
    let Some(raw) = headers.get(IF_NONE_MATCH).and_then(|v| v.to_str().ok()) else {
        return false;
    };
    raw.split(',').any(|token| {
        let t = token.trim();
        t == "*" || t == etag || t.strip_prefix("W/") == Some(etag)
    })
}

async fn favicon_handler() -> Response<Body> {
    Response::builder()
        .status(StatusCode::NO_CONTENT)
        .header(CACHE_CONTROL, "public, max-age=86400")
        .body(Body::empty())
        .unwrap_or_else(|_| empty_500())
}

async fn robots_handler() -> Response<Body> {
    Response::builder()
        .header(CONTENT_TYPE, "text/plain; charset=utf-8")
        .header(CACHE_CONTROL, "public, max-age=3600")
        .body(Body::from("User-agent: *\nAllow: /\n"))
        .unwrap_or_else(|_| empty_500())
}

async fn method_not_allowed(method: Method) -> Response<Body> {
    let body = format!("{{\"error\":\"method_not_allowed\",\"method\":\"{method}\"}}");
    json_response(StatusCode::METHOD_NOT_ALLOWED, body).tap_allow_header()
}

trait AllowHeader {
    fn tap_allow_header(self) -> Self;
}
impl AllowHeader for Response<Body> {
    fn tap_allow_header(mut self) -> Self {
        self.headers_mut()
            .insert("allow", "GET, HEAD".parse().unwrap_or_else(|_| unreachable!()));
        self
    }
}

async fn not_found() -> Response<Body> {
    not_found_response()
}

fn not_found_response() -> Response<Body> {
    let html = r#"<!DOCTYPE html>
<html lang="fa" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>۴۰۴ | صفحه پیدا نشد</title>
<style>html{color-scheme:dark}body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0B0C0F;color:#F2F2EF;font-family:system-ui,Tahoma,sans-serif;text-align:center;padding:24px}
.b{max-width:420px}b{display:block;font-size:5rem;line-height:1;color:#FFD400;font-weight:900}p{color:#B9BCC3;line-height:2;margin:14px 0 22px}
a{display:inline-block;background:#FFD400;color:#111318;font-weight:700;padding:11px 24px;border-radius:999px;text-decoration:none}</style></head>
<body><div class="b"><b>۴۰۴</b><p>این صفحه در پایگاه سان تیم پیدا نشد؛ شاید آدرس تغییر کرده باشد.</p><a href="/">بازگشت به صفحه‌ی اصلی</a></div></body></html>"#;
    Response::builder()
        .status(StatusCode::NOT_FOUND)
        .header(CONTENT_TYPE, "text/html; charset=utf-8")
        .header(CACHE_CONTROL, "no-store")
        .body(Body::from(html))
        .unwrap_or_else(|_| empty_500())
}

fn empty_500() -> Response<Body> {
    Response::builder()
        .status(StatusCode::INTERNAL_SERVER_ERROR)
        .body(Body::empty())
        .unwrap_or_else(|_| Response::new(Body::empty()))
}

// ===========================================================================
// JSON API (hand-rolled JSON keeps the binary dependency-light & fast)
// ===========================================================================

fn json_response(status: StatusCode, body: String) -> Response<Body> {
    Response::builder()
        .status(status)
        .header(CONTENT_TYPE, "application/json; charset=utf-8")
        .header(CACHE_CONTROL, "no-store")
        .header("x-content-type-options", "nosniff")
        .header("server", "sunteam-rust")
        .body(Body::from(body))
        .unwrap_or_else(|_| empty_500())
}

async fn api_health(State(st): State<Arc<AppState>>) -> Response<Body> {
    let body = format!(
        "{{\"status\":\"ok\",\"engine\":\"rust\",\"version\":\"{VERSION}\",\"uptimeMs\":{},\"assets\":{},\"startupMs\":{}}}",
        st.started.elapsed().as_millis(),
        st.assets.len(),
        st.startup_ms
    );
    json_response(StatusCode::OK, body)
}

async fn api_plan() -> Response<Body> {
    let body = "{\"levels\":7,\"ranks\":15,\"retailDiscountPercent\":20,\"maxTotalCommissionPercent\":40,\"starTiers\":[2,3,4,5,6],\"retailBands\":[{\"rate\":10,\"fromToman\":4000000,\"toToman\":6000000},{\"rate\":13,\"fromToman\":6000000,\"toToman\":8000000},{\"rate\":19,\"fromToman\":8000000,\"toToman\":10000000},{\"rate\":25,\"fromToman\":10000000,\"toToman\":null}],\"bv\":{\"min\":500000,\"max\":10000000,\"step\":20000},\"note\":\"Figures mirror the official SunTeam plan; the official plan always prevails.\"}".to_string();
    json_response(StatusCode::OK, body)
}

async fn api_calc(uri: Uri) -> Response<Body> {
    let mut bv: Option<u64> = None;
    let mut band: Option<usize> = None;
    if let Some(q) = uri.query() {
        for pair in q.split('&') {
            let mut it = pair.splitn(2, '=');
            let k = it.next().unwrap_or("");
            let v = it.next().unwrap_or("");
            match k {
                "bv" => bv = v.parse::<u64>().ok(),
                "band" => band = v.parse::<usize>().ok(),
                _ => {}
            }
        }
    }
    let (Some(bv), Some(band)) = (bv, band) else {
        return json_response(
            StatusCode::BAD_REQUEST,
            "{\"error\":\"bad_request\",\"message\":\"query parameters bv (500000..10000000) and band (0..3) are required\"}".to_string(),
        );
    };
    if band >= PLAN_BANDS.len() || bv < BV_MIN || bv > BV_MAX {
        return json_response(
            StatusCode::BAD_REQUEST,
            format!(
                "{{\"error\":\"out_of_range\",\"message\":\"bv must be {BV_MIN}..={BV_MAX} and band 0..={}\"}}",
                PLAN_BANDS.len() - 1
            ),
        );
    }
    let rate = PLAN_BANDS[band];
    let reward = ((bv as f64) * (rate as f64) / 100.0).round() as u64;
    let body = format!(
        "{{\"bv\":{bv},\"band\":{band},\"rate\":{rate},\"reward\":{reward},\"formula\":\"{} × {rate}% = {}\"}}",
        thousands(bv),
        thousands(reward)
    );
    json_response(StatusCode::OK, body)
}

fn thousands(n: u64) -> String {
    let s = n.to_string();
    let mut out = String::with_capacity(s.len() + s.len() / 3);
    let first = s.len() % 3;
    for (i, ch) in s.chars().enumerate() {
        if i > 0 && (i + 3 - first) % 3 == 0 && i >= first {
            out.push(',');
        }
        out.push(ch);
    }
    out
}
