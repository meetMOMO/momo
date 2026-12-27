//! The same few entries in the menu bar and at the pet.

use crate::shell::Shell;
use crate::words::words;
use crate::{chat, pet, setup};
use std::sync::atomic::Ordering::Relaxed;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Manager, WebviewWindow, Wry};

struct Entries {
    menu: Menu<Wry>,
    toggle: MenuItem<Wry>,
}

pub fn build(app: &AppHandle) -> tauri::Result<()> {
    let words = words();
    let entry = |id, text| MenuItem::with_id(app, id, text, true, None::<&str>);
    let toggle = entry("toggle", words.show)?;
    let menu = Menu::with_items(
        app,
        &[
            &toggle,
            &entry("chat", words.chat)?,
            &entry("corner", words.corner)?,
            &entry("server", words.server)?,
            &PredefinedMenuItem::separator(app)?,
            &entry("quit", words.quit)?,
        ],
    )?;
    let tray = TrayIconBuilder::new().tooltip("Momo").menu(&menu);
    // macOS colours the icon itself. On a dark task bar a black one could not be seen.
    let tray = if cfg!(target_os = "macos") {
        tray.icon_templated(tauri::include_image!("icons/tray.png"))
    } else {
        tray.icon(tauri::include_image!("icons/128x128.png"))
    };
    tray.build(app)?;
    app.manage(Entries { menu, toggle });
    Ok(())
}

pub fn choose(app: &AppHandle, entry: &str) {
    match entry {
        "toggle" => {
            let shell = app.state::<Shell>();
            if shell.ready.load(Relaxed) && shell.wanted.load(Relaxed) {
                pet::hide(app);
            } else {
                pet::show(app);
            }
        }
        "chat" => chat::open(app, None),
        "corner" => pet::go_home(app),
        "server" => setup::ask(app),
        "quit" => app.exit(0),
        _ => {}
    }
}

pub fn show_state(app: &AppHandle, shown: bool) {
    let words = words();
    let text = if shown { words.hide } else { words.show };
    let _ = app.state::<Entries>().toggle.set_text(text);
}

pub fn pop_up(pet: &WebviewWindow) {
    let _ = pet.popup_menu(&pet.state::<Entries>().menu);
}
