//! The window with the two pages that come with the app: one asks for the address of the server, one says that the
//! server cannot be reached.

use crate::address::Server;
use crate::shell::Shell;
use crate::{chat, connect, web};
use std::sync::atomic::Ordering::Relaxed;
use tauri::{AppHandle, Manager, State, WebviewUrl, WebviewWindowBuilder};

const LABEL: &str = "setup";
const ADDRESS: &str = "setup.html";
const ERROR: &str = "error.html";

pub fn ask(app: &AppHandle) {
    open(app, ADDRESS, true);
}

/// Why there is no pet to be seen. Only somebody who asked for the pet gets the keyboard moved here.
pub fn explain(app: &AppHandle, asked: bool) {
    open(app, ERROR, asked);
}

fn open(app: &AppHandle, page: &'static str, focus: bool) {
    let app = app.clone();
    // See chat.rs.
    tauri::async_runtime::spawn(async move {
        if let Some(window) = app.get_webview_window(LABEL) {
            if let Some(url) = window.url().ok().and_then(|url| url.join(page).ok()) {
                let _ = window.navigate(url);
            }
        } else {
            let window = WebviewWindowBuilder::new(&app, LABEL, WebviewUrl::App(page.into()))
                .title("Momo")
                .inner_size(440.0, 300.0)
                .resizable(false)
                .maximizable(false)
                .center()
                // Without the keyboard it would else come up behind the window in use.
                .always_on_top(true)
                .focused(false)
                .on_navigation(|url| {
                    url.scheme() == "tauri" || url.host_str() == Some("tauri.localhost")
                });
            let _ = web::apart(&app, window).build();
        }
        if focus && let Some(window) = app.get_webview_window(LABEL) {
            let _ = window.set_focus();
        }
    });
}

/// The server is there again. Somebody who is typing another address is left alone.
pub fn reached(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(LABEL)
        && window.url().is_ok_and(|url| url.path().ends_with(ERROR))
    {
        let _ = window.destroy();
    }
}

#[tauri::command]
pub fn current_server(shell: State<Shell>) -> Option<String> {
    shell.server().map(|server| server.text().to_owned())
}

#[tauri::command(async)]
pub fn use_server(app: AppHandle, address: String) -> Result<(), ()> {
    let server = Server::parse(&address).ok_or(())?;
    let shell = app.state::<Shell>();
    shell.use_server(server);
    shell.wanted.store(true, Relaxed);
    chat::close(&app);
    if let Some(window) = app.get_webview_window(LABEL) {
        let _ = window.destroy();
    }
    connect::connect(&app);
    Ok(())
}

#[tauri::command(async)]
pub fn try_again(app: AppHandle) {
    connect::connect(&app);
}
