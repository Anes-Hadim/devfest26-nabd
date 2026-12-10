import json
import os

import uvicorn

from nabd.gateway.app import ROOT, create_app

if __name__ == "__main__":
    org = os.environ["NABD_ORG"]
    genesis = json.load(open(os.environ.get("NABD_GENESIS", os.path.join(ROOT, "config", "genesis.json"))))
    port = int(os.environ.get("NABD_PORT", genesis["members"][org]["http"].rsplit(":", 1)[1]))
    uvicorn.run(create_app(), host=os.environ.get("NABD_HOST", "127.0.0.1"), port=port,
                log_level=os.environ.get("NABD_LOG", "warning"))
