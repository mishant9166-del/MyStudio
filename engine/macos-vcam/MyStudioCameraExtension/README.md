# MyStudio macOS CoreMediaIO Camera Extension

On macOS 14.1+, browsers (Chrome, Google Meet, Safari) and video apps (Zoom, Teams) only display virtual cameras provided by a signed **CoreMediaIO Camera System Extension** (`CMIOExtensionProvider`).

## What is already wired in MyStudio
1. `engine/src/virtual_camera/VirtualCameraEngine.cpp` writes live 1920x1080 BGRA frames from the preview compositor to `/tmp/mystudio_vcam.shm` and the configured camera name to `/tmp/mystudio_vcam_name.txt`.
2. `Provider.swift` + `main.swift` implement the `CMIOExtensionProvider` reading those frames at 30 fps.

## Signing & Packaging Requirements (Xcode + Apple Developer Account)
1. Install full **Xcode** from the Mac App Store (Command Line Tools alone do not include `.systemextension` bundling/signing).
2. Add a **Camera Extension** target in Xcode (`com.mystudio.desktop.camera-extension`) using `Provider.swift`, `main.swift`, `Info.plist`, and `MyStudioCameraExtension.entitlements`.
3. Add the `com.apple.developer.system-extension.install` entitlement to the host `MyStudio.app` target and sign both targets with your Apple Developer Team ID.
4. For sandboxed production builds, replace `/tmp/mystudio_vcam.shm` with the shared App Group container (`FileManager.default.containerURL(forSecurityApplicationGroupIdentifier:)`).
5. Launch the signed `MyStudio.app` and allow the Camera Extension in **System Settings → General → Login Items & Extensions → Camera Extensions**.
