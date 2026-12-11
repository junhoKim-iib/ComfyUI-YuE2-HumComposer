"""Launch the bundled chooser, the system folder viewer, or the Chrome capture page."""
import json
import os
from pathlib import Path
import subprocess
import sys
from threading import Lock

_picker_lock = Lock()


def choose_path(initial, title, locale, extensions=()):
    if not _picker_lock.acquire(blocking=False):
        raise ValueError('A file chooser is already open')
    try:
        args = [sys.executable, '-I', str(Path(__file__).with_name('folder_dialog.py'))]
        if sys.platform == 'win32':
            from .folder_dialog import foreground_window
            args.extend(['--owner', str(foreground_window())])
        result = subprocess.run([*args, str(initial), title, *sorted(extensions)],
                                capture_output=True, creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
    finally:
        _picker_lock.release()
    if result.returncode:
        raise ValueError('시스템 파일 선택 창을 열 수 없습니다.' if locale == 'ko' else 'The native file chooser could not open.')
    return json.loads(result.stdout)


def open_directory(directory):
    if sys.platform == 'win32':
        os.startfile(str(directory))
    elif sys.platform == 'darwin':
        subprocess.run(['open', str(directory)], check=True)
    else:
        subprocess.run(['xdg-open', str(directory)], check=True)


def launch_chrome(url):
    for root in ('PROGRAMFILES', 'PROGRAMFILES(X86)', 'LOCALAPPDATA'):
        base = os.environ.get(root)
        if base:
            exe = Path(base) / 'Google/Chrome/Application/chrome.exe'
            if exe.is_file():
                subprocess.Popen([str(exe), '--new-window', url])
                return
    raise FileNotFoundError('Chrome is not installed')
