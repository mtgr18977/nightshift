//! No Windows, embute o ícone no .exe (Explorer, barra de tarefas, atalhos).
fn main() {
    println!("cargo:rerun-if-changed=icon/icon.ico");
    #[cfg(windows)]
    {
        let mut res = winresource::WindowsResource::new();
        res.set_icon("icon/icon.ico");
        res.compile().expect("não deu para embutir o ícone no .exe");
    }
}
