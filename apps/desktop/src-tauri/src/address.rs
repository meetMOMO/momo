//! The address of the Momo server that this computer talks to (MOMO-US-608).

use tauri::Url;

#[derive(Clone, Debug, PartialEq)]
pub struct Server(Url);

impl Server {
    /// Takes what a person types. Everything but a plain web address is refused.
    pub fn parse(text: &str) -> Option<Self> {
        let text = text.trim();
        let mut url: Url = if text.contains("://") {
            text.parse().ok()?
        } else {
            format!("https://{text}").parse().ok()?
        };
        let host = url.host_str()?;
        // The host becomes a pattern in the permissions (see pet.rs), where a star would stand for other hosts too.
        if !host
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || b"-._[:]".contains(&byte))
        {
            return None;
        }
        let here = ["127.0.0.1", "localhost", "[::1]"].contains(&host);
        if url.scheme() != "https" && !(url.scheme() == "http" && here) {
            return None;
        }
        if !url.username().is_empty() || url.password().is_some() {
            return None;
        }
        url.set_query(None);
        url.set_fragment(None);
        let path = base(url.path()).to_owned();
        url.set_path(&path);
        Some(Self(url))
    }

    /// As it is shown and saved.
    pub fn text(&self) -> &str {
        self.0.as_str().trim_end_matches('/')
    }

    /// Its origin for the permissions. A colon inside an IPv6 address would begin a name there.
    pub fn pattern(&self) -> String {
        let host = self.0.host_str().unwrap_or_default();
        let origin = self.0.origin().ascii_serialization();
        origin.replace(host, &host.replace(':', "\\:"))
    }

    pub fn owns(&self, url: &Url) -> bool {
        url.origin() == self.0.origin()
    }

    pub fn chat(&self) -> Url {
        self.0.clone()
    }

    pub fn pet(&self) -> Url {
        let mut url = self.0.clone();
        url.set_path(&format!("{}/pet", self.0.path().trim_end_matches('/')));
        url
    }
}

/// People copy the address of the page they have open: `/pet`, `/c`, one conversation below it, or on a developer's
/// machine one below `/local`. The server itself is what comes before that.
fn base(path: &str) -> &str {
    let mut at = 0;
    for part in path.split('/') {
        match part {
            "pet" | "c" => return path[..at].trim_end_matches('/'),
            "local" => return &path[..at + part.len()],
            _ => at += part.len() + 1,
        }
    }
    path.trim_end_matches('/')
}

/// Whether a link may leave the app for the browser of the system.
pub fn leaves(url: &Url) -> bool {
    url.scheme() == "https" && url.username().is_empty() && url.password().is_none()
}

#[cfg(test)]
mod tests {
    use super::*;
    use tauri::utils::url::UrlPattern;

    fn text(typed: &str) -> Option<String> {
        Server::parse(typed).map(|server| server.text().to_owned())
    }

    #[test]
    fn makes_an_address_of_what_people_type() {
        for (typed, address) in [
            ("https://momo.example.com", "https://momo.example.com"),
            (" momo.example.com/ ", "https://momo.example.com"),
            ("Momo.Example.com:8443", "https://momo.example.com:8443"),
            ("https://example.com/momo//", "https://example.com/momo"),
            ("https://example.com/momo?a=1#b", "https://example.com/momo"),
            ("https://猫.example", "https://xn--z7x.example"),
            ("http://127.0.0.1:5173/local", "http://127.0.0.1:5173/local"),
            ("http://localhost:5173", "http://localhost:5173"),
            ("http://[::1]:5173/", "http://[::1]:5173"),
            ("https://momo.example.com/pet", "https://momo.example.com"),
            ("https://momo.example.com/c/", "https://momo.example.com"),
            (
                "https://momo.example.com/c/68534f74-6b2a-40bd-a0d9-5c865f7d7a1d",
                "https://momo.example.com",
            ),
            ("https://example.com/momo/pet?a", "https://example.com/momo"),
            ("https://example.com/cat", "https://example.com/cat"),
            (
                "http://127.0.0.1:5173/local/68534f74",
                "http://127.0.0.1:5173/local",
            ),
            (
                "http://127.0.0.1:5173/local/pet",
                "http://127.0.0.1:5173/local",
            ),
        ] {
            assert_eq!(text(typed).as_deref(), Some(address), "{typed}");
        }
    }

    #[test]
    fn refuses_everything_else() {
        for typed in [
            "",
            "   ",
            "https://",
            "http://momo.example.com",
            "http://192.168.1.4",
            "http://localhost.example.com",
            "ftp://momo.example.com",
            "file:///etc/passwd",
            "tauri://localhost",
            "javascript:alert(1)",
            "https://me:secret@momo.example.com",
            "https://me@momo.example.com",
            "https://*.example.com",
            "https://{momo}.example.com",
            "momo example",
        ] {
            assert_eq!(text(typed), None, "{typed}");
        }
    }

    #[test]
    fn knows_its_pages() {
        let pet = |typed| Server::parse(typed).unwrap().pet().to_string();
        assert_eq!(
            pet("https://momo.example.com"),
            "https://momo.example.com/pet"
        );
        assert_eq!(
            pet("http://127.0.0.1:5173/local"),
            "http://127.0.0.1:5173/local/pet"
        );
    }

    #[test]
    fn owns_only_its_origin() {
        let server = Server::parse("https://momo.example.com/a").unwrap();
        let owns = |url: &str| server.owns(&url.parse().unwrap());
        assert!(owns("https://momo.example.com/b?c"));
        assert!(owns("https://momo.example.com:443/"));
        for foreign in [
            "http://momo.example.com/a",
            "https://momo.example.com:444/a",
            "https://momo.example.com.evil.example/a",
            "about:blank",
            "data:text/html,a",
        ] {
            assert!(!owns(foreign), "{foreign}");
        }
    }

    #[test]
    fn gives_its_permissions_to_nobody_else() {
        for typed in [
            "https://momo.example.com",
            "http://127.0.0.1:5173/local",
            "http://[::1]:5173",
            "https://[2001:db8::7]",
        ] {
            let server = Server::parse(typed).unwrap();
            let pattern: UrlPattern = server.pattern().parse().unwrap();
            assert!(pattern.test(&server.chat()), "{typed}");
            assert!(pattern.test(&server.pet()), "{typed}");
            for foreign in [
                "https://example.com/pet",
                "https://momo.example.com:444/pet",
                "http://127.0.0.1:5174/local/pet",
                "http://[::2]:5173/pet",
            ] {
                assert!(
                    !pattern.test(&foreign.parse().unwrap()),
                    "{typed} {foreign}"
                );
            }
        }
    }

    #[test]
    fn hands_only_https_links_to_the_browser() {
        assert!(leaves(&"https://example.com/a?b".parse().unwrap()));
        for link in [
            "http://example.com",
            "https://me:secret@example.com",
            "file:///etc/passwd",
            "mailto:a@example.com",
        ] {
            assert!(!leaves(&link.parse().unwrap()), "{link}");
        }
    }
}
