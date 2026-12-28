// No enumeration, external HWND input, screen source or file output. The only
// window ever passed to BeginCapture is this process's two-color test panel.
#define NOMINMAX
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <objbase.h>
#include <algorithm>
#include <cstdio>
#include <cstring>
#include <set>
#include <vector>

extern "C" {
__declspec(dllimport) void* __cdecl BeginCapture(HWND);
__declspec(dllimport) int __cdecl FrameSize(void*,int*,int*);
__declspec(dllimport) int __cdecl ReadFrame(void*,void*,int,int,int);
__declspec(dllimport) void __cdecl EndCapture(void*);
}
static int green = 190;
static LRESULT CALLBACK paint(HWND h,UINT msg,WPARAM w,LPARAM l) {
    if (msg == WM_PAINT) {
        PAINTSTRUCT ps{};
        auto dc = BeginPaint(h,&ps);
        RECT r{};
        GetClientRect(h,&r);
        const int middle = r.right / 2;
        auto blue = CreateSolidBrush(RGB(40,86,210));
        auto brush = CreateSolidBrush(RGB(40,green,106));
        FillRect(dc,&r,brush);
        r.right = middle;
        FillRect(dc,&r,blue);
        DeleteObject(blue);
        DeleteObject(brush);
        EndPaint(h,&ps);
        return 0;
    }
    return DefWindowProcW(h,msg,w,l);
}
static void pump() {
    MSG msg{};
    while (PeekMessageW(&msg,nullptr,0,0,PM_REMOVE)) {
        TranslateMessage(&msg);
        DispatchMessageW(&msg);
    }
    Sleep(16);
}
// Require changing source pixels, so a frozen last frame cannot pass.
static bool freshWhileCovered(HWND h, HWND cover, void* ctx, unsigned char* dst,
                              int stride, int width, int height) {
    if (!SetWindowPos(h,cover,0,0,0,0,SWP_NOMOVE|SWP_NOSIZE|SWP_NOACTIVATE)) return false;
    RECT source{}, mask{};
    if (!GetWindowRect(h,&source) || !GetWindowRect(cover,&mask) ||
        source.left<mask.left || source.top<mask.top ||
        source.right>mask.right || source.bottom>mask.bottom) return false;
    std::set<int> colors;
    const auto pixel = dst+size_t(height/2)*stride+(width*3/4)*4;
    for (int i=0;i<120;++i) {
        green = 145+(i*17)%100;
        RedrawWindow(h,nullptr,nullptr,RDW_INVALIDATE|RDW_UPDATENOW);
        pump();
        if (IsIconic(h) || !IsWindowVisible(cover) || GetWindow(h,GW_HWNDPREV)!=cover) return false;
        const int result = ReadFrame(ctx,dst,stride,width,height);
        if (result<0) return false;
        if (result && pixel[1]>pixel[0]+20 && pixel[0]>pixel[2]) {
            colors.insert(pixel[1]);
            if (colors.size()>=5) return true;
        }
    }
    return false;
}
static int validate(HWND h,HWND cover,void* ctx) {
    int width=0, height=0;
    if (FrameSize(ctx,&width,&height)!=1 || width<16 || height<16 || width>800 || height>800) return 12;
    const int stride = width*4+24;
    std::vector<unsigned char> bytes(size_t(stride)*height,0xAB);
    if (ReadFrame(ctx,bytes.data(),stride,width-1,height)!=-2 ||
        ReadFrame(ctx,bytes.data(),width*4-1,width,height)!=-2 ||
        !std::all_of(bytes.begin(),bytes.end(),[](auto byte){return byte==0xAB;})) return 13;
    bool checked = false;
    for (int i=0;i<120;++i) {
        pump();
        InvalidateRect(h,nullptr,FALSE);
        const int result = ReadFrame(ctx,bytes.data(),stride,width,height);
        if (result<0) { std::printf("Unexpected read result %d\n",result); return 14; }
        if (!result) continue;
        for (int y=0;y<height;++y) {
            const auto row = bytes.data()+size_t(y)*stride;
            for (int x=0;x<width;++x) if (row[4*x+3]!=255) return 15;
            for (int j=width*4;j<stride;++j) if (row[j]!=0xAB) return 16;
        }
        const auto a = bytes.data()+size_t(height/2)*stride+(width/4)*4;
        const auto b = bytes.data()+size_t(height/2)*stride+(width*3/4)*4;
        if (a[0]>a[1]+30 && a[1]>a[2] && b[1]>b[0]+20 && b[0]>b[2]) {
            checked=true;
            break;
        }
    }
    if (!checked) return 17;
    std::printf("Verified synthetic %d x %d opaque BGRX and row padding.\n",width,height);
    if (!freshWhileCovered(h,cover,ctx,bytes.data(),stride,width,height)) return 21;
    ShowWindow(h,SW_SHOWMINNOACTIVE);
    for (int i=0;i<10;++i) {
        pump();
        if (!IsIconic(h) || ReadFrame(ctx,bytes.data(),stride,width,height)!=0) return 22;
    }
    ShowWindow(h,SW_SHOWNOACTIVATE);
    if (!freshWhileCovered(h,cover,ctx,bytes.data(),stride,width,height)) return 23;
    std::puts("Covered playback, pause on minimize and covered recovery passed.");
    SetWindowPos(h,nullptr,0,0,224,116,SWP_NOMOVE|SWP_NOACTIVATE|SWP_NOZORDER);
    for (int i=0;i<90;++i) {
        pump();
        InvalidateRect(h,nullptr,FALSE);
        const int result = ReadFrame(ctx,bytes.data(),stride,width,height);
        if (result==-2) return 0;
        if (result<0) return 18;
    }
    return 19;
}
int main(int argc,char** argv) {
    int x=0,y=0;
    if (BeginCapture(nullptr) || FrameSize(nullptr,&x,&y) || ReadFrame(nullptr,nullptr,0,0,0)!=-1) return 5;
    EndCapture(nullptr);
    if (argc!=2 || std::strcmp(argv[1],"--synthetic")!=0) {
        std::puts("Null-context guards passed. No window created or captured.");
        return 0;
    }
    SetProcessDPIAware();
    if (FAILED(CoInitializeEx(nullptr,COINIT_MULTITHREADED))) return 6;
    WNDCLASSW wc{};
    wc.lpfnWndProc = paint;
    wc.hInstance = GetModuleHandleW(nullptr);
    wc.lpszClassName = L"DiscordVoiceSyntheticTestOnly";
    if (!RegisterClassW(&wc)) return 7;
    const DWORD style = WS_EX_NOACTIVATE|WS_EX_TOOLWINDOW;
    auto cover = CreateWindowExW(style,L"STATIC",L"Cover",WS_POPUP|SS_BLACKRECT,
        48,48,208,124,nullptr,nullptr,wc.hInstance,nullptr);
    auto h = CreateWindowExW(style,wc.lpszClassName,
        L"StreamCapture synthetic self-test",WS_POPUP,64,64,176,92,nullptr,nullptr,wc.hInstance,nullptr);
    if (!h || !cover) return 8;
    for (HWND panel : {cover,h}) {
        if (!SetWindowPos(panel,HWND_BOTTOM,0,0,0,0,SWP_NOMOVE|SWP_NOSIZE|SWP_NOACTIVATE|SWP_SHOWWINDOW)) return 10;
        UpdateWindow(panel);
    }
    pump();
    DWORD owner=0;
    if (!GetWindowThreadProcessId(h,&owner) || owner!=GetCurrentProcessId()) return 9;
    auto ctx = BeginCapture(h);
    int rc = ctx ? validate(h,cover,ctx) : 11;
    DestroyWindow(h);
    DestroyWindow(cover);
    if (ctx) {
        if (ReadFrame(ctx,nullptr,0,0,0)!=-1 && !rc) rc=20;
        EndCapture(ctx);
    }
    UnregisterClassW(wc.lpszClassName,wc.hInstance);
    CoUninitialize();
    if (rc) std::printf("Synthetic self-test failed at check %d.\n",rc);
    else std::puts("Resize, closed-source and clean shutdown checks passed.");
    return rc;
}
