// 桌面端入口：Windows 发布版不弹出控制台窗口；实际启动逻辑在 grasssky_lib::run。
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    grasssky_lib::run()
}