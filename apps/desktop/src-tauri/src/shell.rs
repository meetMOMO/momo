//! What the parts of the app share.

use crate::address::Server;
use crate::settings::Settings;
use std::env;
use std::path::PathBuf;
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, AtomicUsize};
use tauri::async_runtime::JoinHandle;

pub struct Shell {
    folder: PathBuf,
    settings: Mutex<Settings>,
    /// The address in use. It may come from the environment and not from the settings.
    server: Mutex<Option<Server>>,
    /// Only for another place than the usual one, see main.rs.
    pub web_data: Option<PathBuf>,
    /// Whether the person wants to see the pet, and whether its page is there to be seen.
    pub wanted: AtomicBool,
    pub ready: AtomicBool,
    /// How many pages the pet window has loaded.
    pub pages: AtomicUsize,
    pub connecting: Task,
    pub watching: Task,
}

impl Shell {
    pub fn new(folder: PathBuf, web_data: Option<PathBuf>) -> Self {
        let settings = Settings::load(&folder);
        let server = env::var("MOMO_DESKTOP_SERVER")
            .ok()
            .or_else(|| settings.server.clone())
            .and_then(|address| Server::parse(&address));
        Self {
            folder,
            settings: Mutex::new(settings),
            server: Mutex::new(server),
            web_data,
            wanted: AtomicBool::new(true),
            ready: AtomicBool::new(false),
            pages: AtomicUsize::new(0),
            connecting: Task::default(),
            watching: Task::default(),
        }
    }

    pub fn server(&self) -> Option<Server> {
        self.server.lock().unwrap().clone()
    }

    pub fn use_server(&self, server: Server) {
        self.change(|settings| settings.server = Some(server.text().into()));
        *self.server.lock().unwrap() = Some(server);
    }

    pub fn settings(&self) -> Settings {
        self.settings.lock().unwrap().clone()
    }

    /// A full disk is no reason to stop: the app only forgets.
    pub fn change(&self, change: impl FnOnce(&mut Settings)) {
        let mut settings = self.settings.lock().unwrap();
        change(&mut settings);
        let _ = settings.save(&self.folder);
    }
}

/// Something that goes on in the background, at most once at a time.
#[derive(Default)]
pub struct Task(Mutex<Option<JoinHandle<()>>>);

impl Task {
    pub fn start(&self, work: impl Future<Output = ()> + Send + 'static) {
        let mut running = self.0.lock().unwrap();
        if let Some(last) = running.take() {
            last.abort();
        }
        *running = Some(tauri::async_runtime::spawn(work));
    }

    pub fn stop(&self) {
        if let Some(last) = self.0.lock().unwrap().take() {
            last.abort();
        }
    }
}
