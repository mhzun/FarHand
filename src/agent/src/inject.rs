//! 键鼠注入：SendInput（windows-sys）。被控端执行侧；仅安装版服务/绿色版进程内可用。
//! 跨会话注入（UAC/登录画面）由服务会话承载——方案见 docs/uac-session0.md（卡2），真机验证 BLOCKED。
#[cfg(windows)]
pub mod win {
    // 常量取 Win32 SDK 数值（windows-sys 各版本常量路径不稳定，SDK 数值为唯一权威）：
    const MOUSEEVENTF_MOVE_ABSOLUTE: u32 = 0x8000;
    const MOUSEEVENTF_LEFTDOWN: u32 = 0x0002;
    const MOUSEEVENTF_LEFTUP: u32 = 0x0004;
    const MOUSEEVENTF_RIGHTDOWN: u32 = 0x0008;
    const MOUSEEVENTF_RIGHTUP: u32 = 0x0010;
    const KEYEVENTF_KEYUP: u32 = 0x0002;
    const KEYEVENTF_SCANCODE: u32 = 0x0008;

    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
        SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, INPUT_MOUSE, KEYBDINPUT, MOUSEINPUT,
    };

    #[derive(Debug, Clone, Copy, PartialEq, Eq)]
    pub enum MouseButton {
        Left,
        Right,
    }

    #[derive(Debug, Clone, Copy)]
    pub struct MouseEvent {
        pub x_norm: u16, // 0..=65535 归一化绝对坐标
        pub y_norm: u16,
        pub button: Option<(MouseButton, bool)>, // (键, 按下?)
    }

    #[derive(Debug, Clone, Copy)]
    pub struct KeyEvent {
        pub scan_code: u16,
        pub down: bool,
    }

    pub fn send_mouse(m: MouseEvent) -> u32 {
        let (flags, dx, dy) = match m.button {
            Some((MouseButton::Left, true)) => (MOUSEEVENTF_MOVE_ABSOLUTE | MOUSEEVENTF_LEFTDOWN, m.x_norm as i32, m.y_norm as i32),
            Some((MouseButton::Left, false)) => (MOUSEEVENTF_MOVE_ABSOLUTE | MOUSEEVENTF_LEFTUP, m.x_norm as i32, m.y_norm as i32),
            Some((MouseButton::Right, true)) => (MOUSEEVENTF_MOVE_ABSOLUTE | MOUSEEVENTF_RIGHTDOWN, m.x_norm as i32, m.y_norm as i32),
            Some((MouseButton::Right, false)) => (MOUSEEVENTF_MOVE_ABSOLUTE | MOUSEEVENTF_RIGHTUP, m.x_norm as i32, m.y_norm as i32),
            None => (MOUSEEVENTF_MOVE_ABSOLUTE, m.x_norm as i32, m.y_norm as i32),
        };
        let input = INPUT {
            r#type: INPUT_MOUSE,
            Anonymous: INPUT_0 {
                mi: MOUSEINPUT { dx, dy, mouseData: 0, dwFlags: flags, time: 0, dwExtraInfo: 0 },
            },
        };
        unsafe { SendInput(1, [input].as_ptr(), std::mem::size_of::<INPUT>() as i32) }
    }

    pub fn send_key(k: KeyEvent) -> u32 {
        let mut flags = KEYEVENTF_SCANCODE;
        if !k.down {
            flags |= KEYEVENTF_KEYUP;
        }
        let input = INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: INPUT_0 {
                ki: KEYBDINPUT { wVk: 0, wScan: k.scan_code, dwFlags: flags, time: 0, dwExtraInfo: 0 },
            },
        };
        unsafe { SendInput(1, [input].as_ptr(), std::mem::size_of::<INPUT>() as i32) }
    }
}

#[cfg(windows)]
pub use win::{send_key, send_mouse, KeyEvent, MouseButton, MouseEvent};

#[cfg(not(windows))]
pub fn send_mouse(_m: ()) -> u32 {
    0
}

/// 冒烟：SendInput 调用约定与链接正确（真机上会移动鼠标一次；CI/无桌面环境返回值不作 PASS 判据）。
#[cfg(windows)]
#[test]
fn sendinput_call_convention_smoke() {
    let n = win::send_mouse(win::MouseEvent { x_norm: 0, y_norm: 0, button: None });
    let _ = n; // u32 返回值；行为验证进真机清单
}

#[cfg(windows)]
#[test]
fn key_event_types_are_sendable() {
    let k = win::KeyEvent { scan_code: 0x1E, down: true };
    let _ = k; // 编译期存在性冒烟
}
