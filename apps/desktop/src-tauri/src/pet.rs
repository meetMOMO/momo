//! The window of the pet and what its page may do with it. The page finds this as `window.momoShell`, see
//! apps/web/src/pet/shell.ts.

use crate::address::Server;
use crate::place::{Area, Pointer, Rest, SIZE, Spot, corner, inside, unit};
use crate::shell::Shell;
use crate::{chat, menu, setup, web};
use std::sync::atomic::Ordering::Relaxed;
use std::time::Duration;
use tauri::ipc::CapabilityBuilder;
use tauri::webview::PageLoadEvent;
use tauri::{AppHandle, Manager, Monitor, PhysicalPosition, WebviewWindow};
use tokio::time::sleep;

pub const LABEL: &str = "pet";

/// Whether the pointer is over something to click. Otherwise a click belongs to whatever is behind the window.
#[tauri::command]
pub fn solid(pet: WebviewWindow, solid: bool) {
    let _ = pet.set_ignore_cursor_events(!solid);
}

/// The window follows the pointer until the button is released.
#[tauri::command]
pub fn grab(pet: WebviewWindow) {
    let _ = pet.start_dragging();
}

#[tauri::command]
pub fn open_chat(app: AppHandle) {
    chat::open(&app, None);
}

#[tauri::command(async)]
pub fn menu(pet: WebviewWindow) {
    menu::pop_up(&pet);
}

/// Lets the pages of the server use the four commands above, only in this window. Nothing of Tauri itself is among them.
pub fn permit(app: &AppHandle, server: &Server) {
    let permissions = CapabilityBuilder::new(LABEL)
        .local(false)
        .remote(server.pattern())
        .window(LABEL)
        .permission("allow-solid")
        .permission("allow-grab")
        .permission("allow-open-chat")
        .permission("allow-menu");
    let _ = app.add_capability(permissions);
}

/// Sends the window to the pet page. It is made the first time and then kept.
pub fn load(app: &AppHandle, server: &Server) -> tauri::Result<WebviewWindow> {
    if let Some(pet) = app.get_webview_window(LABEL) {
        pet.navigate(server.pet())?;
        return Ok(pet);
    }
    let pet = web::window(app, LABEL, server.pet())
        .initialization_script(include_str!("../../dist/bridge.js"))
        .on_page_load(|pet, load| match load.event() {
            // A new page has not said yet where it can be clicked.
            PageLoadEvent::Started => {
                let _ = pet.set_ignore_cursor_events(true);
            }
            PageLoadEvent::Finished => {
                pet.state::<Shell>().pages.fetch_add(1, Relaxed);
            }
        })
        .inner_size(SIZE.0, SIZE.1)
        .resizable(false)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .always_on_top(true)
        .visible_on_all_workspaces(true)
        .skip_taskbar(true)
        .focused(false)
        .accept_first_mouse(true)
        .build()?;
    pet.set_ignore_cursor_events(true)?;
    let area = frame(&pet)?;
    let spot = app
        .state::<Shell>()
        .settings()
        .position
        .and_then(|spot| inside(&displays(&pet), spot, area.size))
        .or_else(|| home(&pet, area.size));
    if let Some(spot) = spot {
        put(&pet, spot);
    }
    Ok(pet)
}

pub fn show(app: &AppHandle) {
    let shell = app.state::<Shell>();
    shell.wanted.store(true, Relaxed);
    if shell.ready.load(Relaxed) {
        appear(app);
    } else if shell.server().is_some() {
        setup::explain(app, true);
    } else {
        setup::ask(app);
    }
}

pub fn hide(app: &AppHandle) {
    app.state::<Shell>().wanted.store(false, Relaxed);
    // Nobody can see any more that the microphone is on, so the page hangs up.
    if let Some(pet) = app.get_webview_window(LABEL) {
        let _ = pet.eval("dispatchEvent(new Event('momo-hidden'))");
    }
    vanish(app);
}

/// Its page is there. Somebody who has hidden the pet does not get it back for that.
pub fn appear(app: &AppHandle) {
    let shell = app.state::<Shell>();
    let Some(pet) = app.get_webview_window(LABEL) else {
        return;
    };
    if !shell.wanted.load(Relaxed) {
        return vanish(app);
    }
    // Showing a window that is there already would give it the keyboard.
    if !pet.is_visible().unwrap_or(false) {
        let _ = pet.show();
    }
    shell.watching.start(watch(pet));
    menu::show_state(app, true);
}

pub fn vanish(app: &AppHandle) {
    app.state::<Shell>().watching.stop();
    if let Some(pet) = app.get_webview_window(LABEL) {
        let _ = pet.hide();
    }
    menu::show_state(app, false);
}

pub fn go_home(app: &AppHandle) {
    if let Some(pet) = app.get_webview_window(LABEL)
        && let Ok(area) = frame(&pet)
        && let Some(spot) = home(&pet, area.size)
    {
        put(&pet, spot);
    }
    show(app);
}

/// The page gets no mouse events while clicks go through the window, so it is told where the pointer is.
async fn watch(pet: WebviewWindow) {
    let mut pointer = Pointer::default();
    let mut rest = Rest::default();
    loop {
        sleep(Duration::from_millis(33)).await;
        let (Ok(at), Ok(area)) = (cursor(&pet), frame(&pet)) else {
            continue;
        };
        if let Some(told) = pointer.step(at, area, area.size.0 / SIZE.0) {
            let detail = match told {
                Some((x, y)) => format!("{{ x: {x}, y: {y} }}"),
                None => "null".into(),
            };
            let _ = pet.eval(format!(
                "dispatchEvent(new CustomEvent('momo-pointer', {{ detail: {detail} }}))"
            ));
        }
        if rest.step(area.at) {
            settle(&pet, area);
        }
    }
}

fn settle(pet: &WebviewWindow, area: Area) {
    let shell = pet.state::<Shell>();
    match inside(&displays(pet), area.at, area.size) {
        Some(spot) if spot != area.at => put(pet, spot),
        Some(spot) if shell.settings().position != Some(spot) => {
            shell.change(|settings| settings.position = Some(spot));
        }
        _ => {}
    }
}

fn cursor(pet: &WebviewWindow) -> tauri::Result<Spot> {
    let at = pet.cursor_position()?;
    let scale = pet
        .primary_monitor()?
        .map_or(1.0, |display| display.scale_factor());
    Ok((at.x / unit(scale), at.y / unit(scale)))
}

fn frame(pet: &WebviewWindow) -> tauri::Result<Area> {
    let scale = pet.scale_factor()?;
    let at = pet.outer_position()?;
    let zoom = scale / unit(scale);
    Ok(Area {
        at: (f64::from(at.x) / unit(scale), f64::from(at.y) / unit(scale)),
        size: (SIZE.0 * zoom, SIZE.1 * zoom),
    })
}

fn put(pet: &WebviewWindow, spot: Spot) {
    if let Ok(scale) = pet.scale_factor() {
        let _ = pet.set_position(PhysicalPosition::new(
            spot.0 * unit(scale),
            spot.1 * unit(scale),
        ));
    }
}

fn home(pet: &WebviewWindow, size: Spot) -> Option<Spot> {
    let display = pet.primary_monitor().ok()??;
    Some(corner(room(&display), size))
}

fn displays(pet: &WebviewWindow) -> Vec<Area> {
    let displays = pet.available_monitors().unwrap_or_default();
    displays.iter().map(room).collect()
}

/// A display without the menu bar and the dock.
fn room(display: &Monitor) -> Area {
    let area = display.work_area();
    let unit = unit(display.scale_factor());
    Area {
        at: (
            f64::from(area.position.x) / unit,
            f64::from(area.position.y) / unit,
        ),
        size: (
            f64::from(area.size.width) / unit,
            f64::from(area.size.height) / unit,
        ),
    }
}
