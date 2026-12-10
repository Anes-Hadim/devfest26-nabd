import os

import uvicorn

from nabd.core.app import create_app

if __name__ == "__main__":
    uvicorn.run(create_app(), host=os.environ.get("NABD_HOST", "127.0.0.1"),
                port=int(os.environ["NABD_PORT"]), log_level=os.environ.get("NABD_LOG", "warning"))
