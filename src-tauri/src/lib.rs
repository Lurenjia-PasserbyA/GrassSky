// GrassSky Tauri 2 原生壳库：桌面端只做窗口托管，全部逻辑与渲染在前端（WebGL2/WebGPU）。
/// 返回运行环境摘要（供前端日志/验收面板标注壳层信息）：壳名、版本、平台三元组。
#[tauri::command]
fn shell_info() -> serde_json::Value {
    serde_json::json!({
        "shell": "tauri",
        "appVersion": env!("CARGO_PKG_VERSION"),
        "target": format!("{}-{}", std::env::consts::OS, std::env::consts::ARCH),
    })
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![shell_info])
        .run(tauri::generate_context!())
        .expect("启动 GrassSky 失败：无法创建 Tauri 运行时");
}

#[cfg(test)]
mod tests {
    #[test]
    fn shell_info_has_tauri_marker() {
        let v = super::shell_info();
        assert_eq!(v["shell"], "tauri");
        assert!(v["target"].as_str().is_some_and(|s| !s.is_empty()));
    }
}