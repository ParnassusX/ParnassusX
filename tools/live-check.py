"""Changes the screens of this computer for a short while, then puts them back.
Used by tools/live-check.js. Windows only.

    python live-check.py show           what would change; nothing is touched
    python live-check.py resolution     a lower resolution on the external screen
    python live-check.py unplug         only the main screen, as if unplugged

With the last two it takes commands from its input, one per line: "away" makes the
change, "home" takes it back, "end" finishes. It also finishes, and puts the
screens back, when its input closes or nobody has spoken for a minute.

The change is never written to the registry. Windows of other programs that moved
because of it are put back where they were. Their titles are never read out.
"""
import ctypes
import queue
import sys
import threading
import time
from ctypes import wintypes

user32 = ctypes.WinDLL('user32', use_last_error=True)
kernel32 = ctypes.WinDLL('kernel32', use_last_error=True)
dwmapi = ctypes.WinDLL('dwmapi')

HWND = wintypes.HWND
EnumProc = ctypes.WINFUNCTYPE(wintypes.BOOL, HWND, wintypes.LPARAM)


class DEVMODEW(ctypes.Structure):
    _fields_ = [
        ('dmDeviceName', wintypes.WCHAR * 32), ('dmSpecVersion', wintypes.WORD), ('dmDriverVersion', wintypes.WORD),
        ('dmSize', wintypes.WORD), ('dmDriverExtra', wintypes.WORD), ('dmFields', wintypes.DWORD),
        ('x', wintypes.LONG), ('y', wintypes.LONG), ('dmDisplayOrientation', wintypes.DWORD), ('dmDisplayFixedOutput', wintypes.DWORD),
        ('dmColor', ctypes.c_short), ('dmDuplex', ctypes.c_short), ('dmYResolution', ctypes.c_short), ('dmTTOption', ctypes.c_short),
        ('dmCollate', ctypes.c_short), ('dmFormName', wintypes.WCHAR * 32), ('dmLogPixels', wintypes.WORD),
        ('dmBitsPerPel', wintypes.DWORD), ('width', wintypes.DWORD), ('height', wintypes.DWORD), ('dmDisplayFlags', wintypes.DWORD),
        ('frequency', wintypes.DWORD), ('unused', wintypes.DWORD * 8),
    ]


class DISPLAY_DEVICEW(ctypes.Structure):
    _fields_ = [
        ('cb', wintypes.DWORD), ('name', wintypes.WCHAR * 32), ('string', wintypes.WCHAR * 128), ('flags', wintypes.DWORD),
        ('id', wintypes.WCHAR * 128), ('key', wintypes.WCHAR * 128),
    ]


class WINDOWPLACEMENT(ctypes.Structure):
    _fields_ = [
        ('length', wintypes.UINT), ('flags', wintypes.UINT), ('showCmd', wintypes.UINT),
        ('minimum', wintypes.POINT), ('maximum', wintypes.POINT), ('normal', wintypes.RECT),
    ]


assert ctypes.sizeof(DEVMODEW) == 220 and ctypes.sizeof(WINDOWPLACEMENT) == 44, 'unexpected structure size'

pointer = ctypes.POINTER
for function, arguments in [
    (user32.SetProcessDpiAwarenessContext, [ctypes.c_void_p]),
    (user32.EnumDisplayDevicesW, [wintypes.LPCWSTR, wintypes.DWORD, pointer(DISPLAY_DEVICEW), wintypes.DWORD]),
    (user32.EnumDisplaySettingsW, [wintypes.LPCWSTR, wintypes.DWORD, pointer(DEVMODEW)]),
    (user32.ChangeDisplaySettingsExW, [wintypes.LPCWSTR, pointer(DEVMODEW), HWND, wintypes.DWORD, wintypes.LPVOID]),
    (user32.EnumWindows, [EnumProc, wintypes.LPARAM]),
    (user32.IsWindow, [HWND]), (user32.IsWindowVisible, [HWND]), (user32.GetWindowTextLengthW, [HWND]),
    (user32.GetClassNameW, [HWND, wintypes.LPWSTR, ctypes.c_int]),
    (user32.GetWindowRect, [HWND, pointer(wintypes.RECT)]),
    (user32.GetWindowPlacement, [HWND, pointer(WINDOWPLACEMENT)]), (user32.SetWindowPlacement, [HWND, pointer(WINDOWPLACEMENT)]),
    (user32.SetWindowPos, [HWND, HWND, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, wintypes.UINT]),
    (user32.GetWindowThreadProcessId, [HWND, pointer(wintypes.DWORD)]),
    (kernel32.OpenProcess, [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]),
    (kernel32.QueryFullProcessImageNameW, [wintypes.HANDLE, wintypes.DWORD, wintypes.LPWSTR, pointer(wintypes.DWORD)]),
    (kernel32.CloseHandle, [wintypes.HANDLE]),
    (dwmapi.DwmGetWindowAttribute, [HWND, wintypes.DWORD, ctypes.c_void_p, wintypes.DWORD]),
]:
    function.argtypes = arguments
kernel32.OpenProcess.restype = wintypes.HANDLE

user32.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4))  # real pixels, also on scaled screens


# ---- Screens ----------------------------------------------------------------

def mode_of(name, index=0xFFFFFFFF):  # by default the mode in use
    mode = DEVMODEW()
    mode.dmSize = ctypes.sizeof(DEVMODEW)
    return mode if user32.EnumDisplaySettingsW(name, index, ctypes.byref(mode)) else None


def screens():
    """[(name, is the main one, (x, y, width, height, frequency))] of the screens in use."""
    found = []
    for index in range(64):
        device = DISPLAY_DEVICEW()
        device.cb = ctypes.sizeof(device)
        if not user32.EnumDisplayDevicesW(None, index, ctypes.byref(device), 0):
            break
        if device.flags & 1:
            mode = mode_of(device.name)
            found.append((device.name, bool(device.flags & 4), (mode.x, mode.y, mode.width, mode.height, mode.frequency)))
    return found


def lower_mode(name):
    """The largest mode with the same proportions that is clearly smaller."""
    now = mode_of(name)
    best = None
    for index in range(2000):
        mode = mode_of(name, index)
        if mode is None:
            break
        same_shape = abs(mode.width / mode.height - now.width / now.height) < 0.03
        if not same_shape or mode.width > now.width * 0.8 or mode.width < 1000 or mode.dmBitsPerPel != now.dmBitsPerPel:
            continue
        if best is None or mode.width > best.width:
            best = mode
    if best is not None:
        best.dmFields = 0x80000 | 0x100000  # only width and height
        if user32.ChangeDisplaySettingsExW(name, ctypes.byref(best), None, 2, None) != 0:  # 2: only test it
            best = None
    return best


def read_arrangement():
    paths, modes = wintypes.UINT(), wintypes.UINT()
    user32.GetDisplayConfigBufferSizes(2, ctypes.byref(paths), ctypes.byref(modes))
    path_data, mode_data = (ctypes.c_ubyte * (72 * paths.value))(), (ctypes.c_ubyte * (64 * modes.value))()
    error = user32.QueryDisplayConfig(2, ctypes.byref(paths), path_data, ctypes.byref(modes), mode_data, None)
    if error:
        raise OSError(f'QueryDisplayConfig: {error}')
    return paths.value, path_data, modes.value, mode_data


def write_arrangement(arrangement):
    paths, path_data, modes, mode_data = arrangement
    return user32.SetDisplayConfig(paths, path_data, modes, mode_data, 0x80 | 0x20 | 0x400)  # apply, as supplied, allow adjustments


# ---- Windows of other programs ----------------------------------------------

def rect_of(window):
    rect = wintypes.RECT()
    user32.GetWindowRect(window, ctypes.byref(rect))
    return rect.left, rect.top, rect.right, rect.bottom


def program_of(window):
    process_id = wintypes.DWORD()
    user32.GetWindowThreadProcessId(window, ctypes.byref(process_id))
    process = kernel32.OpenProcess(0x1000, False, process_id.value)
    if not process:
        return ''
    name, size = ctypes.create_unicode_buffer(1024), wintypes.DWORD(1024)
    kernel32.QueryFullProcessImageNameW(process, 0, name, ctypes.byref(size))
    kernel32.CloseHandle(process)
    return name.value.lower()


def other_windows():
    found = []

    def look(window, _):
        if not user32.IsWindowVisible(window) or user32.GetWindowTextLengthW(window) == 0:
            return True
        hidden = wintypes.DWORD()
        dwmapi.DwmGetWindowAttribute(window, 14, ctypes.byref(hidden), 4)
        kind = ctypes.create_unicode_buffer(64)
        user32.GetClassNameW(window, kind, 64)
        if hidden.value or kind.value in ('Progman', 'WorkerW') or 'ms-playwright' in program_of(window):
            return True
        placement = WINDOWPLACEMENT()
        placement.length = ctypes.sizeof(placement)
        user32.GetWindowPlacement(window, ctypes.byref(placement))
        found.append((window, placement, rect_of(window)))
        return True

    callback = EnumProc(look)
    user32.EnumWindows(callback, 0)
    return found


def put_back(saved):
    moved = fixed = 0
    for window, placement, rect in saved:
        if not user32.IsWindow(window) or rect_of(window) == rect:
            continue
        moved += 1
        maximized = placement.showCmd == 3
        placement.showCmd = 7 if placement.showCmd == 2 else 4  # never take the focus
        user32.SetWindowPlacement(window, ctypes.byref(placement))
        if maximized:  # only now is it on the right screen
            placement.showCmd = 3
            user32.SetWindowPlacement(window, ctypes.byref(placement))
        elif rect_of(window) != rect:
            left, top, right, bottom = rect
            user32.SetWindowPos(window, None, left, top, right - left, bottom - top, 0x14)  # keep order and focus
        fixed += rect_of(window) == rect
    return moved, fixed


# ---- The check --------------------------------------------------------------

PATIENCE_S = 60


def say(*words):
    print(*words, flush=True)


def commands():
    """The lines of the input; "end" when it closes or stays silent for too long."""
    lines = queue.Queue()

    def listen():
        for line in sys.stdin:
            lines.put(line.strip())
        lines.put('end')

    threading.Thread(target=listen, daemon=True).start()
    while True:
        try:
            line = lines.get(timeout=PATIENCE_S)
        except queue.Empty:
            line = 'end'
        yield line
        if line == 'end':
            return


def main():
    how = sys.argv[1] if len(sys.argv) > 1 else 'show'
    before = screens()
    external = next((name for name, main_screen, _ in before if not main_screen), None)
    target = external or before[0][0]
    lower = lower_mode(target)

    if how == 'show':
        for name, main_screen, (x, y, width, height, frequency) in before:
            say(f'{name}: {width}x{height} at {x},{y}, {frequency} Hz{", main" if main_screen else ""}')
        say(f'would change {target} to {lower.width}x{lower.height}' if lower else f'{target} has no smaller mode')
        say(f'windows of other programs: {len(other_windows())}')
        return 0
    if (how == 'unplug' and not external) or (how == 'resolution' and not lower):
        say('NOTHING this computer has no second screen' if how == 'unplug' else 'NOTHING no smaller resolution')
        return 2

    arrangement = read_arrangement()
    others = other_windows()

    def away():
        if how == 'unplug':
            return user32.SetDisplayConfig(0, None, 0, None, 0x80 | 0x1)  # apply, main screen only
        return user32.ChangeDisplaySettingsExW(target, ctypes.byref(lower), None, 0, None)

    def home():
        if screens() == before:
            return True
        if how == 'resolution':
            user32.ChangeDisplaySettingsExW(None, None, None, 0, None)  # back to the user's own settings
        if screens() != before:
            write_arrangement(arrangement)
        if screens() != before:
            user32.SetDisplayConfig(0, None, 0, None, 0x80 | 0x4)  # apply, extended desktop as Windows remembers it
        for _ in range(20):  # a monitor can take a moment to answer
            if screens() == before:
                return True
            time.sleep(0.25)
        return False

    say('READY')
    try:
        for command in commands():
            if command == 'away':
                error = away()
                say('AWAY' if error == 0 else f'NOTHING error {error}')
            elif command == 'home':
                say('HOME', 'same' if home() else 'DIFFERENT')
    finally:
        same = home()
        time.sleep(3)  # let Windows finish first
        moved, fixed = put_back(others)
        say(f'END {"same" if same else "DIFFERENT"}; other windows: {len(others)} open, {moved} out of place, {fixed} put back')
    return 0


if __name__ == '__main__':
    sys.exit(main())
