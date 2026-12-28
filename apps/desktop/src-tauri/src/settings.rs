//! What the app remembers on this computer.

use crate::place::Spot;
use serde::{Deserialize, Serialize};
use std::fs;
use std::io;
use std::path::Path;

#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
#[serde(default)]
pub struct Settings {
    pub server: Option<String>,
    pub position: Option<Spot>,
}

const FILE: &str = "settings.json";

impl Settings {
    /// A missing or broken file is a first start.
    pub fn load(folder: &Path) -> Self {
        fs::read(folder.join(FILE))
            .ok()
            .and_then(|text| serde_json::from_slice(&text).ok())
            .unwrap_or_default()
    }

    /// The new file takes the place of the old one in one step, so a crash leaves one of them whole.
    pub fn save(&self, folder: &Path) -> io::Result<()> {
        fs::create_dir_all(folder)?;
        let next = folder.join("settings.new");
        fs::write(&next, serde_json::to_vec_pretty(self)?)?;
        fs::rename(next, folder.join(FILE))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn come_back_as_they_were_saved() {
        let folder = std::env::temp_dir().join(format!("momo-settings-{}", std::process::id()));
        assert_eq!(Settings::load(&folder), Settings::default());
        let settings = Settings {
            server: Some("https://momo.example.com".into()),
            position: Some((-12.0, 34.5)),
        };
        settings.save(&folder).unwrap();
        assert_eq!(Settings::load(&folder), settings);
        fs::write(folder.join(FILE), "{ \"position\": 7").unwrap();
        assert_eq!(Settings::load(&folder), Settings::default());
        fs::remove_dir_all(folder).unwrap();
    }
}
