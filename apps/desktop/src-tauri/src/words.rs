//! What a person reads in the menus, in the language of the system.

pub struct Words {
    pub show: &'static str,
    pub hide: &'static str,
    pub chat: &'static str,
    pub corner: &'static str,
    pub server: &'static str,
    pub quit: &'static str,
}

const CHINESE: Words = Words {
    show: "显示 Momo",
    hide: "隐藏 Momo",
    chat: "打开聊天",
    corner: "回到角落",
    server: "更改服务器网址…",
    quit: "退出 Momo",
};
const ENGLISH: Words = Words {
    show: "Show Momo",
    hide: "Hide Momo",
    chat: "Open Chat",
    corner: "Back to Its Corner",
    server: "Change Server Address…",
    quit: "Quit Momo",
};

pub fn words() -> &'static Words {
    speak(&sys_locale::get_locale().unwrap_or_default())
}

fn speak(language: &str) -> &'static Words {
    if language.starts_with("zh") {
        &CHINESE
    } else {
        &ENGLISH
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn speaks_chinese_or_english() {
        for (language, quit) in [
            ("zh-Hans-CN", "退出 Momo"),
            ("zh_TW", "退出 Momo"),
            ("en-US", "Quit Momo"),
            ("fr", "Quit Momo"),
            ("", "Quit Momo"),
        ] {
            assert_eq!(speak(language).quit, quit, "{language}");
        }
    }
}
