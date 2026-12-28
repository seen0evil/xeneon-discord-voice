// Local window-only capture for the Discord voice widget. x64, C++/WinRT.
// The caller selects and validates the Discord HWND, presents consent and
// rechecks its identity before calling this API on a dedicated worker thread.
#define NOMINMAX
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <roapi.h>
#include <d3d11.h>
#include <dxgi.h>
#include <windows.graphics.capture.interop.h>
#include <windows.graphics.directx.direct3d11.interop.h>
#include <winrt/Windows.Foundation.h>
#include <winrt/Windows.Graphics.Capture.h>
#include <winrt/Windows.Graphics.DirectX.Direct3D11.h>
#include <atomic>
#include <cstdint>
#include <memory>

namespace {
using namespace winrt::Windows::Graphics::Capture;
using winrt::Windows::Graphics::DirectX::Direct3D11::IDirect3DDevice;
using winrt::Windows::Graphics::DirectX::DirectXPixelFormat;
using DxgiAccess = ::Windows::Graphics::DirectX::Direct3D11::IDirect3DDxgiInterfaceAccess;
using winrt::check_hresult;
using winrt::com_ptr;

bool validWindow(HWND hwnd, DWORD pid) noexcept {
    DWORD actual = 0;
    return hwnd && pid && hwnd != GetDesktopWindow() && hwnd != GetShellWindow()
        && GetAncestor(hwnd, GA_ROOT) == hwnd && IsWindowVisible(hwnd)
        && GetWindowThreadProcessId(hwnd, &actual) && actual == pid;
}

// Declared first in Capture so all other members are released before WinRT.
struct Apartment {
    Apartment() {
        HRESULT hr = RoInitialize(RO_INIT_MULTITHREADED);
        if (hr == RPC_E_CHANGED_MODE) hr = RoInitialize(RO_INIT_SINGLETHREADED);
        check_hresult(hr);
    }
    ~Apartment() { RoUninitialize(); }
};

struct Capture {
    Apartment apartment;
    DWORD thread = GetCurrentThreadId(), pid = 0;
    HWND hwnd = nullptr;
    int width = 0, height = 0;
    com_ptr<ID3D11Device> device;
    com_ptr<ID3D11DeviceContext> context;
    com_ptr<ID3D11Texture2D> staging;
    IDirect3DDevice winDevice{nullptr};
    GraphicsCaptureItem item{nullptr};
    Direct3D11CaptureFramePool pool{nullptr};
    GraphicsCaptureSession session{nullptr};
    std::shared_ptr<std::atomic_bool> ended = std::make_shared<std::atomic_bool>(false);
    winrt::event_token closedToken{};

    ~Capture() noexcept {
        ended->store(true);
        if (item && closedToken.value) item.Closed(closedToken);
        try { if (session) session.Close(); } catch (...) {}
        try { if (pool) pool.Close(); } catch (...) {}
    }

    bool begin(HWND source, DWORD owner) {
        hwnd = source;
        pid = owner;
        if (!GraphicsCaptureSession::IsSupported() || !validWindow(hwnd, pid)) return false;
        auto factory = winrt::get_activation_factory<GraphicsCaptureItem, IGraphicsCaptureItemInterop>();
        check_hresult(factory->CreateForWindow(hwnd, winrt::guid_of<GraphicsCaptureItem>(), winrt::put_abi(item)));
        closedToken = item.Closed([flag = ended](auto const&, auto const&) noexcept { flag->store(true); });
        auto size = item.Size();
        width = size.Width;
        height = size.Height;
        if (width <= 0 || height <= 0 || width > 16384 || height > 16384) return false;
        check_hresult(D3D11CreateDevice(nullptr, D3D_DRIVER_TYPE_HARDWARE, nullptr,
            D3D11_CREATE_DEVICE_BGRA_SUPPORT, nullptr, 0, D3D11_SDK_VERSION,
            device.put(), nullptr, context.put()));
        com_ptr<::IInspectable> projected;
        check_hresult(CreateDirect3D11DeviceFromDXGIDevice(device.as<IDXGIDevice>().get(), projected.put()));
        winDevice = projected.as<IDirect3DDevice>();
        D3D11_TEXTURE2D_DESC desc{};
        desc.Width = width;
        desc.Height = height;
        desc.MipLevels = desc.ArraySize = desc.SampleDesc.Count = 1;
        desc.Format = DXGI_FORMAT_B8G8R8A8_UNORM;
        desc.Usage = D3D11_USAGE_STAGING;
        desc.CPUAccessFlags = D3D11_CPU_ACCESS_READ;
        check_hresult(device->CreateTexture2D(&desc, nullptr, staging.put()));
        pool = Direct3D11CaptureFramePool::CreateFreeThreaded(
            winDevice, DirectXPixelFormat::B8G8R8A8UIntNormalized, 2, size);
        session = pool.CreateCaptureSession(item);
        // The capture border stays on. Never request borderless access, include
        // the pointer or choose a display when this specific window fails.
        session.IsCursorCaptureEnabled(false);
        if (!validWindow(hwnd, pid) || ended->load()) return false;
        session.StartCapture();
        return true;
    }

    int read(void* dst, int stride, int w, int h) {
        if (ended->load() || !validWindow(hwnd, pid)) return -1;
        if (!dst || w != width || h != height || stride < width * 4 ||
            static_cast<int64_t>(stride) * height > INT32_MAX) return -2;
        if (IsIconic(hwnd)) return 0;
        Direct3D11CaptureFrame frame{nullptr};
        // Drain at most the depth of the pool. Keep only the newest frame.
        for (int n = 0; n != 2; ++n) {
            auto next = pool.TryGetNextFrame();
            if (!next) break;
            if (frame) frame.Close();
            frame = std::move(next);
        }
        if (!frame) return 0;
        const auto size = frame.ContentSize();
        if (size.Width != width || size.Height != height) { frame.Close(); return -2; }
        com_ptr<ID3D11Texture2D> source;
        auto access = frame.Surface().as<DxgiAccess>();
        check_hresult(access->GetInterface(__uuidof(ID3D11Texture2D), source.put_void()));
        D3D11_TEXTURE2D_DESC desc{};
        source->GetDesc(&desc);
        if (desc.Width < static_cast<UINT>(width) || desc.Height < static_cast<UINT>(height) ||
            desc.Format != DXGI_FORMAT_B8G8R8A8_UNORM || desc.SampleDesc.Count != 1) {
            frame.Close();
            return -2;
        }
        const D3D11_BOX area{0,0,0,static_cast<UINT>(width),static_cast<UINT>(height),1};
        context->CopySubresourceRegion(staging.get(), 0, 0, 0, 0, source.get(), 0, &area);
        D3D11_MAPPED_SUBRESOURCE map{};
        check_hresult(context->Map(staging.get(), 0, D3D11_MAP_READ, 0, &map));
        // The caller owns a top-down 32bpp RGB bitmap. Respect GPU pitch and
        // the caller's row padding independently and force every pixel opaque.
        for (int y = 0; y < height; ++y) {
            auto row = reinterpret_cast<uint32_t const*>(static_cast<BYTE const*>(map.pData) + size_t(y) * map.RowPitch);
            auto target = reinterpret_cast<uint32_t*>(static_cast<BYTE*>(dst) + size_t(y) * stride);
            for (int x = 0; x < width; ++x) target[x] = row[x] | 0xff000000u;
        }
        context->Unmap(staging.get(), 0);
        frame.Close();
        return ended->load() || !validWindow(hwnd, pid) ? -1 : 1;
    }
};
}

#define EXPORT extern "C" __declspec(dllexport)
EXPORT void* __cdecl BeginCapture(HWND hwnd) noexcept {
    try {
        DWORD pid = 0;
        if (!hwnd || !GetWindowThreadProcessId(hwnd, &pid) || !validWindow(hwnd, pid)) return nullptr;
        auto ctx = std::make_unique<Capture>();
        if (!ctx->begin(hwnd, pid)) return nullptr;
        return ctx.release();
    } catch (...) { return nullptr; }
}
EXPORT int __cdecl FrameSize(void* handle, int* w, int* h) noexcept {
    auto ctx = static_cast<Capture*>(handle);
    if (!ctx || !w || !h || ctx->thread != GetCurrentThreadId() || ctx->ended->load()) return 0;
    *w = ctx->width;
    *h = ctx->height;
    return 1;
}
EXPORT int __cdecl ReadFrame(void* handle, void* dst, int stride, int w, int h) noexcept {
    auto ctx = static_cast<Capture*>(handle);
    if (!ctx || ctx->thread != GetCurrentThreadId()) return -1;
    try { return ctx->read(dst, stride, w, h); } catch (...) { return -1; }
}
EXPORT void __cdecl EndCapture(void* handle) noexcept {
    auto ctx = static_cast<Capture*>(handle);
    if (ctx && ctx->thread == GetCurrentThreadId()) delete ctx;
}
