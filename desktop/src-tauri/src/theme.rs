//! The theme is remembered here as well as in the page, so that the window has
//! the right color before any of the page has loaded.

use std::{fs, path::Path};

use serde::{Deserialize, Serialize};
use tauri::window::Color;

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Theme {
    Light,
    Dark,
    #[default]
    System,
}

const FILE: &str = "theme";

impl Theme {
    pub fn remembered(dir: &Path) -> Self {
        match fs::read_to_string(dir.join(FILE)).as_deref() {
            Ok("light") => Theme::Light,
            Ok("dark") => Theme::Dark,
            _ => Theme::System,
        }
    }

    pub fn remember(self, dir: &Path) -> std::io::Result<()> {
        fs::create_dir_all(dir)?;
        let name = match self {
            Theme::Light => "light",
            Theme::Dark => "dark",
            Theme::System => "system",
        };
        fs::write(dir.join(FILE), name)
    }

    /// `None` follows the system.
    pub fn native(self) -> Option<tauri::Theme> {
        match self {
            Theme::Light => Some(tauri::Theme::Light),
            Theme::Dark => Some(tauri::Theme::Dark),
            Theme::System => None,
        }
    }

    pub fn is_dark(self, is_system_dark: bool) -> bool {
        match self {
            Theme::Light => false,
            Theme::Dark => true,
            Theme::System => is_system_dark,
        }
    }
}

/// The color of the canvas.
pub fn background(is_dark: bool) -> Color {
    if is_dark {
        Color(0x12, 0x12, 0x12, 0xff)
    } else {
        Color(0xff, 0xff, 0xff, 0xff)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn remembers() {
        let dir = std::env::temp_dir().join(format!("dyldraw-theme-{}", std::process::id()));
        assert_eq!(Theme::remembered(&dir), Theme::System);
        for theme in [Theme::Dark, Theme::Light, Theme::System] {
            theme.remember(&dir).unwrap();
            assert_eq!(Theme::remembered(&dir), theme);
        }
        let _ = fs::remove_dir_all(dir);
    }
}
