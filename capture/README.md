# StreamCapture

This x64 DLL uses Windows Graphics Capture and a hardware D3D11 device to read a single window. It keeps the Windows capture border, disables the cursor, and has no display capture path. Use Windows 10 version 2004 or later or Windows 11. Capture can be unavailable for protected content, unsupported GPUs, or restricted desktop sessions.

## Calling from the picker

The picker must obtain consent, identify the selected Discord process and recheck the selected window before starting capture. The DLL accepts a specific visible top-level HWND, rejects the desktop and shell, and tracks the original window's process. It never chooses another source. It can see the entire selected window, including any other content subsequently shown in that window.

Use a **single dedicated worker thread**, preferably MTA, for every operation from start to disposal. The DLL initializes and balances the WinRT apartment on this thread. Do not pass a context to a thread-pool task or close it on the UI thread.

The exports have C linkage and use the Cdecl calling convention. In C#, use IntPtr for handles and pointers, int for dimensions and return codes, and out int for the two size outputs.

| Function | Result |
| --- | --- |
| `void* BeginCapture(HWND hwnd)` | Returns a context, or null on failure. |
| `int FrameSize(void* ctx, int* w, int* h)` | Returns 1 immediately with the initial pixel size, or 0 on error. |
| `int ReadFrame(void* ctx, void* dst, int stride, int w, int h)` | Returns 1 for a fresh opaque BGRX frame, 0 when no new frame is available or the source is minimized, −1 for a lost source or fatal error, and −2 for a size or buffer mismatch. |
| `void EndCapture(void* ctx)` | Releases the session. Call exactly once for each non-null context, including after an error. |

Pass a writable, top-down 32-bit RGB buffer with a positive stride of at least four bytes per pixel. A locked Format32bppRgb bitmap is suitable. Only publish a frame when ReadFrame returns 1. On −2, dispose the session and recreate it for the same verified source if its size changed. Stop on −1. Stop and clear the last frame when the user closes the viewer or leaves the call.

## Build and test

Run these commands from the repository root with a current Visual Studio C++ x64 toolchain and Windows SDK including C++/WinRT headers. The runtime is linked statically with /MT.

```powershell
.\capture\build.ps1 -BuildTest
.\dist\tests\StreamCaptureTest.exe
.\dist\tests\StreamCaptureTest.exe --synthetic
```

The first test checks null arguments without starting capture. The synthetic test calls the same DLL as the picker. It checks pixels and row padding, verifies that a covered panel keeps updating, then minimizes and restores it to check pausing and recovery. It also checks resizing and closing the source. The test captures only its own panel and writes no images.
