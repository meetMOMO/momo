//! What the two windows with a page of the server have in common.

use crate::address::leaves;
use crate::chat;
use crate::shell::Shell;
use std::hash::{DefaultHasher, Hash, Hasher};
use std::path::Path;
use std::process::Command;
use tauri::webview::{NewWindowResponse, PermissionKind, PermissionResponse};
use tauri::{AppHandle, Manager, Url, WebviewUrl, WebviewWindowBuilder, Wry};

pub fn window<'a>(
    app: &'a AppHandle,
    label: &str,
    url: Url,
) -> WebviewWindowBuilder<'a, Wry, AppHandle> {
    let (going, opening) = (app.clone(), app.clone());
    let builder = WebviewWindowBuilder::new(app, label, WebviewUrl::External(url))
        .title("Momo")
        // The page of the server stays in its window. This holds for frames too.
        .on_navigation(move |url| {
            let own = owns(&going, url);
            if !own {
                browse(url);
            }
            own
        })
        .on_new_window(move |url, _| {
            if owns(&opening, &url) {
                chat::open(&opening, Some(url));
            } else {
                browse(&url);
            }
            NewWindowResponse::Deny
        })
        // Only a page of the server can ask, because no other gets into the window. The system asks the person.
        .on_permission_request(|_, kind| match kind {
            PermissionKind::Microphone => PermissionResponse::Allow,
            _ => PermissionResponse::Deny,
        });
    apart(app, builder)
}

/// Gives a window the cookies and the storage of this instance, see main.rs.
pub fn apart<'a>(
    app: &AppHandle,
    builder: WebviewWindowBuilder<'a, Wry, AppHandle>,
) -> WebviewWindowBuilder<'a, Wry, AppHandle> {
    match &app.state::<Shell>().web_data {
        // WebKit only takes a number for that, WebKitGTK only a folder.
        Some(folder) => builder
            .profile_identifier(u128::from(mark(folder)).to_be_bytes())
            .data_directory(folder.join("web")),
        None => builder,
    }
}

fn owns(app: &AppHandle, url: &Url) -> bool {
    app.state::<Shell>()
        .server()
        .is_some_and(|server| server.owns(url))
}

pub fn mark(folder: &Path) -> u64 {
    let mut hasher = DefaultHasher::new();
    folder.hash(&mut hasher);
    hasher.finish()
}

fn browse(url: &Url) {
    if !leaves(url) {
        return;
    }
    let mut command = if cfg!(target_os = "macos") {
        Command::new("/usr/bin/open")
    } else if cfg!(windows) {
        let mut command = Command::new("rundll32");
        command.arg("url.dll,FileProtocolHandler");
        command
    } else {
        Command::new("xdg-open")
    };
    let _ = command.arg(url.as_str()).spawn();
}
