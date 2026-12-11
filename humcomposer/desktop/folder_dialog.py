"""Native file and folder choosers, run in a separate process so Tk owns its main thread."""
import ctypes
from ctypes import wintypes
import json
import sys


def foreground_window():
    foreground = ctypes.windll.user32.GetForegroundWindow
    foreground.restype = wintypes.HWND
    return foreground() or 0


def _position_windows_dialog(root, owner):
    class MonitorInfo(ctypes.Structure):
        _fields_ = [('size', wintypes.DWORD), ('monitor', wintypes.RECT),
                    ('work', wintypes.RECT), ('flags', wintypes.DWORD)]

    user32 = ctypes.windll.user32
    if owner and user32.IsWindow(wintypes.HWND(owner)):
        user32.MonitorFromWindow.restype = wintypes.HANDLE
        monitor = user32.MonitorFromWindow(wintypes.HWND(owner), 2)
    else:
        x, y = root.winfo_pointerxy()
        user32.MonitorFromPoint.restype = wintypes.HANDLE
        monitor = user32.MonitorFromPoint(wintypes.POINT(x, y), 2)
    info = MonitorInfo()
    info.size = ctypes.sizeof(info)
    if not user32.GetMonitorInfoW(wintypes.HANDLE(monitor), ctypes.byref(info)):
        raise ctypes.WinError()
    work = info.work
    x, y = (work.left + work.right) // 2, (work.top + work.bottom) // 2
    root.overrideredirect(True)
    root.attributes('-alpha', 0)
    root.geometry(f'1x1+{x}+{y}')
    root.deiconify()
    root.update_idletasks()

    # The shell chooses the dialog size. Position it once that size is known.
    parent = wintypes.HWND(int(root.frame(), 16))
    user32.GetWindow.restype = wintypes.HWND

    def center():
        popup = user32.GetWindow(parent, 6)  # GW_ENABLEDPOPUP
        bounds = wintypes.RECT()
        hwnd = wintypes.HWND(popup)
        if (not popup or popup == parent.value or not user32.IsWindowVisible(hwnd)
                or not user32.GetWindowRect(hwnd, ctypes.byref(bounds))):
            root.after(20, center)
            return
        width, height = bounds.right - bounds.left, bounds.bottom - bounds.top
        left = max(work.left, (work.left + work.right - width) // 2)
        top = max(work.top, (work.top + work.bottom - height) // 2)
        user32.SetWindowPos(hwnd, None, left, top, 0, 0, 0x0015)  # Keep size, Z order and focus.

    root.after(20, center)


def choose(initial, title, extensions=(), owner=None):
    from tkinter import Tk, filedialog
    if sys.platform == 'win32':
        user32 = ctypes.windll.user32
        # Use the same screen coordinates for the Studio window and Tk on mixed-DPI displays.
        user32.SetThreadDpiAwarenessContext(ctypes.c_void_p(-4))
        if owner is None:
            owner = foreground_window()
    root = Tk()
    root.withdraw()
    try:
        if sys.platform == 'win32':
            _position_windows_dialog(root, owner)
        root.attributes('-topmost', True)
        if extensions:
            return filedialog.askopenfilename(parent=root, initialdir=initial, title=title,
                                              filetypes=[(title, ' '.join('*' + suffix for suffix in extensions))])
        return filedialog.askdirectory(parent=root, initialdir=initial, title=title, mustexist=True)
    finally:
        root.destroy()


if __name__ == '__main__':
    args = sys.argv[1:]
    owner = None
    if args[:1] == ['--owner']:
        owner = int(args[1])
        args = args[2:]
    print(json.dumps(choose(args[0], args[1], args[2:], owner)))
