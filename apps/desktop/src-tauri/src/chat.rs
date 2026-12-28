//! The full chat in an ordinary window.

use crate::shell::Shell;
use crate::web;
use tauri::{AppHandle, Manager, Url};

const LABEL: &str = "chat";

/// `page` is another page of the server than the chat itself.
pub fn open(app: &AppHandle, page: Option<Url>) {
    let Some(server) = app.state::<Shell>().server() else {
        return;
    };
    let app = app.clone();
    // Not right here: on Windows a window cannot be made while an event of another one is handled.
    tauri::async_runtime::spawn(async move {
        if let Some(chat) = app.get_webview_window(LABEL) {
            if let Some(page) = page {
                let _ = chat.navigate(page);
            }
            let _ = chat.unminimize();
            let _ = chat.set_focus();
            return;
        }
        let _ = web::window(&app, LABEL, page.unwrap_or_else(|| server.chat()))
            .inner_size(1100.0, 780.0)
            .min_inner_size(360.0, 480.0)
            .center()
            // The export of the memories, into the folder for downloads.
            .on_download(|_, _| true)
            .build();
    });
}

pub fn close(app: &AppHandle) {
    if let Some(chat) = app.get_webview_window(LABEL) {
        let _ = chat.destroy();
    }
}
