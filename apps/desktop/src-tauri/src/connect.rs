//! Gets the pet page into its window, and says so when that does not work.

use crate::address::Server;
use crate::shell::Shell;
use crate::{pet, setup};
use std::sync::atomic::Ordering::Relaxed;
use std::time::Duration;
use tauri::async_runtime::channel;
use tauri::{AppHandle, Manager, WebviewWindow};
use tokio::time::{Instant, sleep, timeout};

const AGAIN: Duration = Duration::from_secs(5);
const SLOW: Duration = Duration::from_secs(10);
const LOST: Duration = Duration::from_secs(30);

pub fn connect(app: &AppHandle) {
    let shell = app.state::<Shell>();
    shell.ready.store(false, Relaxed);
    let Some(server) = shell.server() else {
        return setup::ask(app);
    };
    pet::permit(app, &server);
    let app = app.clone();
    shell.connecting.start(async move {
        let mut explained = false;
        while !arrives(&app, &server, &mut explained).await {
            pet::vanish(&app);
            explain(&app, &mut explained);
            sleep(AGAIN).await;
        }
        app.state::<Shell>().ready.store(true, Relaxed);
        setup::reached(&app);
        pet::appear(&app);
    });
}

/// Once is enough: somebody may have closed the window or be typing another address in it. Nobody misses a hidden pet.
fn explain(app: &AppHandle, explained: &mut bool) {
    if !*explained && app.state::<Shell>().wanted.load(Relaxed) {
        setup::explain(app, false);
        *explained = true;
    }
}

async fn arrives(app: &AppHandle, server: &Server, explained: &mut bool) -> bool {
    let shell = app.state::<Shell>();
    let before = shell.pages.load(Relaxed);
    let Ok(pet) = pet::load(app, server) else {
        return false;
    };
    let start = Instant::now();
    while start.elapsed() < LOST {
        sleep(Duration::from_millis(100)).await;
        if shell.pages.load(Relaxed) != before {
            return is_page(&pet).await;
        }
        // Tauri does not say when a page fails to load. But then WebKit goes back to the last address, and has none if
        // it was the first: nobody answered, or the certificate is wrong.
        if !pet.url().is_ok_and(|url| server.owns(&url)) {
            return false;
        }
        if start.elapsed() > SLOW {
            explain(app, explained);
        }
    }
    false
}

/// Whether the server answers with the page and not with an error, as a proxy does while the server behind it is away.
/// WebKit does not tell the status of the page itself, so this asks once more.
async fn is_page(pet: &WebviewWindow) -> bool {
    let (tell, mut told) = channel(1);
    let _ = pet.eval_with_callback(
        "(() => {
            const request = new XMLHttpRequest();
            request.open('HEAD', location.href, false);
            request.setRequestHeader('Accept', 'text/html');
            request.send();
            return request.status;
        })()",
        move |status| {
            let _ = tell.try_send(status);
        },
    );
    match timeout(AGAIN, told.recv()).await {
        Ok(status) => status.as_deref() == Some("200"),
        // Something that takes so long to draw is not an error page.
        Err(_) => true,
    }
}
