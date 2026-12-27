//! Momo on the desktop (MOMO-US-608): the pet page of a Momo server in a transparent window, and its chat in an
//! ordinary one.

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod address;
mod chat;
mod connect;
mod menu;
mod pet;
mod place;
mod settings;
mod setup;
mod shell;
mod web;
mod words;

use shell::Shell;
use std::env;
use std::path::PathBuf;
use tauri::{Manager, RunEvent, WindowEvent};

fn main() {
    let mut context = tauri::generate_context!();
    // Another place for the settings and the web data, so that a test never meets the real ones. It is also an instance
    // of its own beside the real pet.
    let data = env::var_os("MOMO_DESKTOP_DATA").map(PathBuf::from);
    if let Some(data) = &data {
        let identifier = format!("{}.{:x}", context.config().identifier, web::mark(data));
        context.config_mut().identifier = identifier;
    }
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            pet::show(app)
        }))
        .invoke_handler(tauri::generate_handler![
            pet::solid,
            pet::grab,
            pet::open_chat,
            pet::menu,
            setup::current_server,
            setup::use_server,
            setup::try_again,
        ])
        .on_menu_event(|app, event| menu::choose(app, event.id().as_ref()))
        .on_window_event(|window, event| {
            // The pet is only ever hidden: its page goes on listening for a login.
            if let (pet::LABEL, WindowEvent::CloseRequested { api, .. }) = (window.label(), event) {
                api.prevent_close();
                pet::hide(window.app_handle());
            }
        })
        .setup(|app| {
            let folder = match &data {
                Some(data) => data.clone(),
                None => app.path().app_config_dir()?,
            };
            app.manage(Shell::new(folder, data));
            menu::build(app.handle())?;
            connect::connect(app.handle());
            Ok(())
        });
    #[cfg(target_os = "macos")]
    let builder = builder
        // The pet comes without taking the keyboard from anybody.
        .activate_ignoring_other_apps(false)
        // The system may end a page, for instance to get memory back. Without this the window would stay empty.
        .on_web_content_process_terminate(|webview| {
            if webview.label() == pet::LABEL {
                connect::connect(webview.app_handle());
            } else {
                let _ = webview.reload();
            }
        });
    builder
        .build(context)
        .expect("Momo cannot start")
        .run(|app, event| match event {
            #[cfg(target_os = "macos")]
            RunEvent::Reopen { .. } => pet::show(app),
            // The last window was closed. The pet or the menu bar icon is still there.
            RunEvent::ExitRequested {
                code: None, api, ..
            } => api.prevent_exit(),
            _ => {}
        });
}
