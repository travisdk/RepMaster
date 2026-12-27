//! Carries the messages of the sync between the user's own devices over the local network (see docs/sync.md). One
//! connection is one message and its answer, each sent as four bytes of length and then UTF-8 text. What is in them is
//! worked out, encrypted and checked by the page (src/core/sync); this side only refuses addresses outside the local
//! network. It listens only when the page asks it to, and stops with the app.

use serde::Serialize;
use std::collections::HashMap;
use std::io::{Read, Write};
use std::net::{IpAddr, Ipv4Addr, SocketAddr, TcpListener, TcpStream, UdpSocket};
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::mpsc::{channel, Sender};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{Emitter, Manager};

/// The same port every time, so that a firewall rule and a paired device keep working.
pub const PORT: u16 = 47615;
const MAX_MESSAGE: usize = 4 * 1024 * 1024;
const MAX_CONNECTIONS: usize = 8;
/// Taking in a big repertoire takes a while on a slow device.
const ANSWER_TIME: Duration = Duration::from_secs(120);
const READ_TIME: Duration = Duration::from_secs(20);
const CONNECT_TIME: Duration = Duration::from_secs(5);

#[derive(Default)]
pub struct SyncState {
    stop: Mutex<Option<Arc<AtomicBool>>>,
    waiting: Mutex<HashMap<u64, Sender<String>>>,
    next: AtomicU64,
}

#[derive(Serialize, Clone)]
struct Request {
    id: u64,
    text: String,
}

#[derive(Serialize)]
pub struct Listening {
    port: u16,
    address: Option<String>,
}

/// Addresses of a home or office network (and this computer itself). Nothing that can be reached from the internet.
fn local(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => v4.is_private() || v4.is_loopback() || v4.is_link_local(),
        IpAddr::V6(v6) => v6.to_ipv4_mapped().is_some_and(|v4| local(v4.into())),
    }
}

/// This computer's address on the local network: the one it would send from. Nothing is sent to find it.
fn own_address() -> Option<String> {
    ["192.168.255.254:9", "10.255.255.254:9", "172.31.255.254:9", "8.8.8.8:9"].iter().find_map(|to| {
        let socket = UdpSocket::bind("0.0.0.0:0").ok()?;
        socket.connect(to).ok()?;
        let ip = socket.local_addr().ok()?.ip();
        (local(ip) && !ip.is_loopback()).then(|| ip.to_string())
    })
}

fn read_message(stream: &mut TcpStream) -> std::io::Result<String> {
    let bad = |what: &str| std::io::Error::new(std::io::ErrorKind::InvalidData, what.to_string());
    let mut length = [0u8; 4];
    stream.read_exact(&mut length)?;
    let length = u32::from_be_bytes(length) as usize;
    if length > MAX_MESSAGE {
        return Err(bad("too long"));
    }
    // grown as the bytes come, so a claimed length costs nothing until it is sent
    let mut body = Vec::new();
    stream.take(length as u64).read_to_end(&mut body)?;
    if body.len() != length {
        return Err(bad("cut off"));
    }
    String::from_utf8(body).map_err(|_| bad("not text"))
}

fn write_message(stream: &mut TcpStream, text: &str) -> std::io::Result<()> {
    if text.len() > MAX_MESSAGE {
        return Err(std::io::Error::new(std::io::ErrorKind::InvalidInput, "too long"));
    }
    stream.write_all(&(text.len() as u32).to_be_bytes())?;
    stream.write_all(text.as_bytes())?;
    stream.flush()
}

/// Accept connections until `stop`; each message is given to `answer`.
fn serve(listener: TcpListener, stop: Arc<AtomicBool>, answer: Arc<dyn Fn(String) -> Option<String> + Send + Sync>) {
    let open = Arc::new(AtomicUsize::new(0));
    while !stop.load(Ordering::SeqCst) {
        let Ok((mut stream, peer)) = listener.accept() else {
            std::thread::sleep(Duration::from_millis(50));
            continue;
        };
        // neither end may be a public address, whatever network the computer is on
        let here = stream.local_addr().map(|a| local(a.ip())).unwrap_or(false);
        if !here || !local(peer.ip()) || open.load(Ordering::SeqCst) >= MAX_CONNECTIONS {
            continue;
        }
        open.fetch_add(1, Ordering::SeqCst);
        let (open, answer) = (open.clone(), answer.clone());
        std::thread::spawn(move || {
            let _ = stream.set_nonblocking(false);
            let _ = stream.set_read_timeout(Some(READ_TIME));
            let _ = stream.set_write_timeout(Some(READ_TIME));
            if let Some(reply) = read_message(&mut stream).ok().and_then(|text| answer(text)) {
                let _ = write_message(&mut stream, &reply);
            }
            open.fetch_sub(1, Ordering::SeqCst);
        });
    }
}

#[tauri::command]
pub fn sync_listen(app: tauri::AppHandle, state: tauri::State<SyncState>) -> Result<Listening, String> {
    let mut running = state.stop.lock().unwrap();
    if running.is_none() {
        let listener = TcpListener::bind((Ipv4Addr::UNSPECIFIED, PORT)).map_err(|e| e.to_string())?;
        listener.set_nonblocking(true).map_err(|e| e.to_string())?;
        let stop = Arc::new(AtomicBool::new(false));
        *running = Some(stop.clone());
        let answer = move |text: String| {
            let state = app.state::<SyncState>();
            let id = state.next.fetch_add(1, Ordering::SeqCst);
            let (send, receive) = channel();
            state.waiting.lock().unwrap().insert(id, send);
            let reply = app.emit("sync-request", Request { id, text }).ok().and_then(|()| receive.recv_timeout(ANSWER_TIME).ok());
            state.waiting.lock().unwrap().remove(&id);
            reply
        };
        std::thread::spawn(move || serve(listener, stop, Arc::new(answer)));
    }
    Ok(Listening { port: PORT, address: own_address() })
}

#[tauri::command]
pub fn sync_unlisten(state: tauri::State<SyncState>) {
    if let Some(stop) = state.stop.lock().unwrap().take() {
        stop.store(true, Ordering::SeqCst);
    }
}

#[tauri::command]
pub fn sync_reply(state: tauri::State<SyncState>, id: u64, text: String) {
    if let Some(send) = state.waiting.lock().unwrap().remove(&id) {
        let _ = send.send(text);
    }
}

fn request(address: &str, port: u16, text: &str) -> Result<String, String> {
    let ip: Ipv4Addr = address.parse().map_err(|_| "not an address".to_string())?;
    if !local(ip.into()) {
        return Err("not on the local network".into());
    }
    let run = || -> std::io::Result<String> {
        let mut stream = TcpStream::connect_timeout(&SocketAddr::from((ip, port)), CONNECT_TIME)?;
        stream.set_read_timeout(Some(ANSWER_TIME))?;
        stream.set_write_timeout(Some(READ_TIME))?;
        write_message(&mut stream, text)?;
        read_message(&mut stream)
    };
    run().map_err(|e| e.to_string())
}

/// One message to the answering device, and its answer. Made from here, not from the page, so that the app needs no
/// opening for unencrypted web traffic.
#[tauri::command]
pub async fn sync_request(address: String, port: u16, text: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || request(&address, port, &text)).await.map_err(|e| e.to_string())?
}

/// What the other device calls this one; empty when the system does not say (the page then makes a name).
#[tauri::command]
pub fn sync_device_name() -> String {
    std::env::var("COMPUTERNAME")
        .ok()
        .or_else(|| std::fs::read_to_string("/etc/hostname").ok())
        .map(|n| n.trim().to_string())
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_local_addresses() {
        for yes in ["192.168.1.4", "10.0.2.2", "172.16.0.1", "127.0.0.1", "169.254.3.3", "::ffff:192.168.0.2"] {
            assert!(local(yes.parse().unwrap()), "{yes}");
        }
        for no in ["8.8.8.8", "172.32.0.1", "100.64.0.1", "0.0.0.0", "2001:db8::1", "::ffff:1.1.1.1"] {
            assert!(!local(no.parse().unwrap()), "{no}");
        }
        assert!(request("8.8.8.8", 80, "x").is_err());
        assert!(request("example.com", 80, "x").is_err());
    }

    #[test]
    fn a_message_and_its_answer() {
        let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        listener.set_nonblocking(true).unwrap();
        let port = listener.local_addr().unwrap().port();
        let stop = Arc::new(AtomicBool::new(false));
        let s = stop.clone();
        let server = std::thread::spawn(move || serve(listener, s, Arc::new(|text| Some(format!("got {text}")))));
        let long = "æ".repeat(500_000);
        assert_eq!(request("127.0.0.1", port, &long).unwrap(), format!("got {long}"));
        // a length past the limit ends the connection without an answer
        let mut stream = TcpStream::connect(("127.0.0.1", port)).unwrap();
        stream.write_all(&u32::MAX.to_be_bytes()).unwrap();
        let mut reply = Vec::new();
        let _ = stream.read_to_end(&mut reply);
        assert!(reply.is_empty());
        stop.store(true, Ordering::SeqCst);
        server.join().unwrap();
    }
}
