// Disposable GDI panels only. No external handles accepted, window search,
// desktop capture, user input, saved pictures, or access to other programs.
#define NOMINMAX
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <d3d11.h>
#include <dxgi.h>
#include <windows.graphics.capture.interop.h>
#include <windows.graphics.directx.direct3d11.interop.h>
#include <winrt/Windows.Foundation.h>
#include <winrt/Windows.Graphics.Capture.h>
#include <winrt/Windows.Graphics.DirectX.Direct3D11.h>
#include <cstdio>
#include <set>

using namespace winrt::Windows::Graphics::Capture;
using winrt::Windows::Graphics::DirectX::Direct3D11::IDirect3DDevice;
using winrt::Windows::Graphics::DirectX::DirectXPixelFormat;
using DxgiAccess = ::Windows::Graphics::DirectX::Direct3D11::IDirect3DDxgiInterfaceAccess;
using winrt::check_hresult;
using winrt::com_ptr;

struct Panels {
    const wchar_t* name = L"TwoSyntheticPanelsOnly";
    HWND source{}, cover{};
    ~Panels() {
        if (source) DestroyWindow(source);
        if (cover) DestroyWindow(cover);
        UnregisterClassW(name,GetModuleHandleW(nullptr));
    }
    bool open() {
        WNDCLASSW wc{};
        wc.lpfnWndProc = DefWindowProcW;
        wc.hInstance = GetModuleHandleW(nullptr);
        wc.lpszClassName = name;
        if (!RegisterClassW(&wc)) return false;
        constexpr DWORD ex = WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW;
        cover = CreateWindowExW(ex,name,L"Cover",WS_POPUP,68,68,228,164,nullptr,nullptr,wc.hInstance,nullptr);
        source = CreateWindowExW(ex,name,L"Source",WS_POPUP,92,92,180,116,nullptr,nullptr,wc.hInstance,nullptr);
        if (!cover || !source) return false;
        for (HWND own : {cover,source}) {
            DWORD pid = 0;
            if (!GetWindowThreadProcessId(own,&pid) || pid != GetCurrentProcessId()) return false;
            if (!SetWindowPos(own,HWND_BOTTOM,0,0,0,0,SWP_NOMOVE|SWP_NOSIZE|SWP_NOACTIVATE|SWP_SHOWWINDOW)) return false;
        }
        return contained();
    }
    bool contained() {
        RECT a{}, b{};
        return GetWindowRect(source,&a) && GetWindowRect(cover,&b) && a.left>b.left
            && a.top>b.top && a.right<b.right && a.bottom<b.bottom;
    }
    static bool fill(HWND hwnd, COLORREF color) {
        // Request new, different GDI output on every iteration, including minimized.
        HDC dc = GetDC(hwnd);
        if (!dc) return false;
        RECT r{0,0,228,164};
        SetDCBrushColor(dc,color);
        bool ok = FillRect(dc,&r,static_cast<HBRUSH>(GetStockObject(DC_BRUSH)))!=0;
        ReleaseDC(hwnd,dc);
        return ok;
    }
    bool animate(int step) {
        MSG msg{};
        while (PeekMessageW(&msg,nullptr,0,0,PM_REMOVE)) {
            TranslateMessage(&msg);
            DispatchMessageW(&msg);
        }
        // Independent green source and red foreground. Changing blue encodes time.
        auto value = 24 + (step*17)%203;
        bool ok = fill(source,RGB(24,186,value));
        fill(cover,RGB(180,24,250-value));
        GdiFlush();
        return ok;
    }
};

struct Probe {
    com_ptr<ID3D11Device> device;
    com_ptr<ID3D11DeviceContext> context;
    com_ptr<ID3D11Texture2D> staging;
    IDirect3DDevice projected{nullptr};
    GraphicsCaptureItem item{nullptr};
    Direct3D11CaptureFramePool pool{nullptr};
    GraphicsCaptureSession session{nullptr};
    int width{}, height{};
    ~Probe() {
        try { if (session) session.Close(); } catch (...) {}
        try { if (pool) pool.Close(); } catch (...) {}
    }
    void open(Panels const& own) {
        auto factory=winrt::get_activation_factory<GraphicsCaptureItem,IGraphicsCaptureItemInterop>();
        check_hresult(factory->CreateForWindow(own.source,winrt::guid_of<GraphicsCaptureItem>(),winrt::put_abi(item)));
        auto size = item.Size();
        width=size.Width; height=size.Height;
        check_hresult(D3D11CreateDevice(nullptr,D3D_DRIVER_TYPE_HARDWARE,nullptr,D3D11_CREATE_DEVICE_BGRA_SUPPORT,
            nullptr,0,D3D11_SDK_VERSION,device.put(),nullptr,context.put()));
        com_ptr<::IInspectable> obj;
        check_hresult(CreateDirect3D11DeviceFromDXGIDevice(device.as<IDXGIDevice>().get(),obj.put()));
        projected=obj.as<IDirect3DDevice>();
        D3D11_TEXTURE2D_DESC desc{};
        desc.Width=desc.Height=desc.MipLevels=desc.ArraySize=desc.SampleDesc.Count=1;
        desc.Format=DXGI_FORMAT_B8G8R8A8_UNORM;
        desc.Usage=D3D11_USAGE_STAGING;
        desc.CPUAccessFlags=D3D11_CPU_ACCESS_READ;
        check_hresult(device->CreateTexture2D(&desc,nullptr,staging.put()));
        pool=Direct3D11CaptureFramePool::CreateFreeThreaded(projected,DirectXPixelFormat::B8G8R8A8UIntNormalized,2,size);
        session=pool.CreateCaptureSession(item);
        session.IsCursorCaptureEnabled(false);
        session.StartCapture();
    }
    // The probe always polls WGC. It deliberately does not gate on IsIconic,
    // title, window visibility, or other picker-side logic. Copy one pixel only.
    int pixel() {
        Direct3D11CaptureFrame frame{nullptr};
        for (int i=0; i<2; ++i) {
            auto newer=pool.TryGetNextFrame();
            if (!newer) break;
            if (frame) frame.Close();
            frame=std::move(newer);
        }
        if (!frame) return -1;
        auto size=frame.ContentSize();
        if (size.Width!=width || size.Height!=height) {frame.Close();return -2;}
        com_ptr<ID3D11Texture2D> texture;
        auto access=frame.Surface().as<DxgiAccess>();
        check_hresult(access->GetInterface(__uuidof(ID3D11Texture2D),texture.put_void()));
        const UINT x=width/2, y=height/2;
        const D3D11_BOX box{x,y,0,x+1,y+1,1};
        context->CopySubresourceRegion(staging.get(),0,0,0,0,texture.get(),0,&box);
        D3D11_MAPPED_SUBRESOURCE row{};
        check_hresult(context->Map(staging.get(),0,D3D11_MAP_READ,0,&row));
        int color = *static_cast<DWORD*>(row.pData) & 0xffffff;
        context->Unmap(staging.get(),0);
        frame.Close();
        return color;
    }
};

static int sample(Panels& p,Probe& probe,int phase) {
    const bool mini=phase==1;
    int frames=0, draws=0, skipped=0, changed=0, wrong=0, resized=0, last=-1;
    std::set<int> distinct;
    constexpr int warm=10, polls=32;
    for (int i=0; i<warm+polls; ++i) {
        bool drawn=p.animate(phase*50+i);
        Sleep(40);
        int pixel=probe.pixel();
        if (i<warm) continue;
        if (!!IsIconic(p.source)!=mini || (!mini && !p.contained())) return -100;
        draws += drawn;
        if (pixel==-1) {++skipped;continue;}
        if (pixel==-2) {++resized;continue;}
        ++frames;
        if (((pixel>>8)&255) <= ((pixel>>16)&255)+75) {++wrong;continue;}
        if (last>=0 && pixel!=last) ++changed;
        distinct.insert(pixel);
        last=pixel;
    }
    std::printf("%s: polls=%d GDI-success=%d frames=%d distinct-source-colors=%zu changes=%d no-frame=%d size-changed=%d non-source-colors=%d\n",
        phase==0?"covered":(mini?"minimized":"restored-covered"),polls,draws,frames,distinct.size(),changed,skipped,resized,wrong);
    return static_cast<int>(distinct.size());
}
static int test() {
    Panels panels;
    if (!panels.open()) return 2;
    panels.animate(0);
    Probe probe;
    probe.open(panels);
    std::printf("WGC synthetic source: %dx%d, 10 settling polls then 32 measured polls per phase\n",probe.width,probe.height);
    int covered=sample(panels,probe,0);
    if (covered<0) return 3;
    ShowWindow(panels.source,SW_SHOWMINNOACTIVE);
    int minimized=sample(panels,probe,1);
    if (minimized<0) return 4;
    ShowWindow(panels.source,SW_SHOWNOACTIVATE);
    if (!SetWindowPos(panels.source,HWND_BOTTOM,0,0,0,0,SWP_NOMOVE|SWP_NOSIZE|SWP_NOACTIVATE)) return 5;
    int restored=sample(panels,probe,2);
    if (restored<0) return 6;
    return covered>=5 && restored>=5 ? 0 : 7;
}
int main() {
    SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
    try {
        winrt::init_apartment(winrt::apartment_type::multi_threaded);
        int result=test();
        winrt::uninit_apartment();
        return result;
    } catch (winrt::hresult_error const& e) {
        std::printf("WGC error 0x%08X\n",static_cast<unsigned>(e.code().value));
        return 8;
    }
}
