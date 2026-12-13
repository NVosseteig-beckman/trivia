"""Development server: auto-reloads on code changes, and running games survive the reloads.

    uv run backend/dev.py [port] [--lan]

Games are saved to .state/ on every change and restored on start. Open WebSockets would normally make uvicorn wait
forever before reloading; the short graceful-shutdown timeout drops them, and the browsers reconnect by themselves.
--lan listens on all interfaces so phones on the same network can join.
"""

import sys
from pathlib import Path

import uvicorn

HERE = Path(__file__).resolve().parent

if __name__ == "__main__":
    port = next((int(a) for a in sys.argv[1:] if a.isdigit()), 8000)
    uvicorn.run(
        "app.main:app",
        app_dir=str(HERE),
        host="0.0.0.0" if "--lan" in sys.argv else "127.0.0.1",
        port=port,
        reload=True,
        reload_dirs=[str(HERE / "app")],
        timeout_graceful_shutdown=1,
    )
