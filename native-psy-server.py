#!/usr/bin/env python3
"""Loopback-only bridge for the native Psytrance UI. No external API or cloud.

python native-psy-server.py --renderer /path/to/phos_render --output ./native-sessions
Open http://127.0.0.1:8766/. Never expose this service to the internet.
"""
import argparse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import re
import secrets
import shutil
import subprocess
import sys
import threading
import uuid

HERE = Path(__file__).resolve().parent
STYLES = {"Full-On", "Goa", "Progressive", "Dark Forest", "Hi-Tech"}
FILES = {"master.wav":"audio/wav", "score.mid":"audio/midi",
         "session.phosset":"application/octet-stream", "report.json":"application/json"}
DATA = ("library.phoswt","melody.phosmdl","bass.phosmdl")

def validate_request(data):
    if not isinstance(data, dict) or set(data) != {"style","seed","seconds"}:
        raise ValueError("Invalid request")
    style, seed, seconds = data["style"], data["seed"], data["seconds"]
    if not isinstance(style,str) or style not in STYLES:
        raise ValueError("Invalid style")
    if type(seed) is not int or not 0 <= seed <= 4294967295:
        raise ValueError("Invalid seed")
    if type(seconds) is not int or seconds not in (30,60,420):
        raise ValueError("Invalid duration")
    return style, seed, seconds

def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--renderer",type=Path,required=True)
    p.add_argument("--output",type=Path,default=Path("native-sessions"))
    p.add_argument("--port",type=int,default=8766)
    a = p.parse_args()
    exe, root = a.renderer.resolve(), a.output.resolve()
    if not exe.is_file() or any(not (exe.parent/n).is_file() for n in DATA):
        p.error("Install complete official Phosphene release and data first")
    root.mkdir(parents=True,exist_ok=True)
    token=secrets.token_urlsafe(32)
    lock=threading.Lock()
    published=set()
    expected=f"127.0.0.1:{a.port}"
    page=(HERE/"native-psy.html").read_text(encoding="utf-8").replace(
        "<head>",'<head><meta name="native-token" content="'+token+'">',1).encode()

    class Handler(BaseHTTPRequestHandler):
        def allowed_host(self):
            return self.headers.get("Host")==expected
        def headers_for(self,code,kind,size):
            self.send_response(code)
            self.send_header("Content-Type",kind)
            self.send_header("Content-Length",str(size))
            self.send_header("Cache-Control","no-store")
            self.send_header("X-Content-Type-Options","nosniff")
            self.send_header("Referrer-Policy","no-referrer")
            self.send_header("Content-Security-Policy","default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; media-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'")
            self.end_headers()
        def answer(self,code,data,kind="application/json"):
            payload=json.dumps(data,ensure_ascii=False).encode() if kind=="application/json" else data
            self.headers_for(code,kind,len(payload))
            self.wfile.write(payload)
        def do_GET(self):
            if not self.allowed_host():
                return self.answer(403,{"error":"Invalid host"})
            if self.path in ("/","/native-psy.html"):
                return self.answer(200,page,"text/html; charset=utf-8")
            bank = re.fullmatch(r"/open-sounds/(808-(?:kick-tight|kick-round|hat-closed|hat-open|clap|snare)\.wav|manifest\.json|LICENSE\.txt)",self.path)
            if bank:
                f = HERE/"open-sounds"/bank[1]
                if not f.is_file() or f.is_symlink():
                    return self.answer(404,{"error":"Not found"})
                kind = "audio/wav" if f.suffix==".wav" else "application/json" if f.suffix==".json" else "text/plain; charset=utf-8"
                self.headers_for(200,kind,f.stat().st_size)
                with f.open("rb") as stream:
                    shutil.copyfileobj(stream,self.wfile,1024*1024)
                return
            m=re.fullmatch(r"/result/([a-f0-9]{32})/([a-z.]+)",self.path)
            if not m or m[1] not in published or m[2] not in FILES:
                return self.answer(404,{"error":"Not found"})
            f=root/m[1]/m[2]
            if not f.is_file() or f.is_symlink():
                return self.answer(404,{"error":"Not found"})
            self.headers_for(200,FILES[m[2]],f.stat().st_size)
            with f.open("rb") as stream:
                shutil.copyfileobj(stream,self.wfile,1024*1024)
        def do_POST(self):
            if (not self.allowed_host() or self.path!="/api/render" or
                self.headers.get("Origin")!="http://"+expected or
                not secrets.compare_digest(self.headers.get("X-Native-Token",""),token) or
                self.headers.get_content_type()!="application/json"):
                return self.answer(403,{"error":"Unauthorized local request"})
            try:
                n=int(self.headers.get("Content-Length","0"))
                if not 0<n<=2048: raise ValueError("Invalid size")
                style,seed,seconds=validate_request(json.loads(self.rfile.read(n)))
            except (ValueError,TypeError):
                return self.answer(400,{"error":"Invalid parameters"})
            if not lock.acquire(blocking=False):
                return self.answer(409,{"error":"A render is already running"})
            ident=uuid.uuid4().hex
            out=root/ident
            try:
                result=subprocess.run([sys.executable,str(HERE/"native-psy.py"),"track",
                    "--renderer",str(exe),"--out",str(out),"--style",style,
                    "--seed",str(seed),"--seconds",str(seconds)],
                    capture_output=True,text=True,timeout=3700)
                if result.returncode:
                    raise RuntimeError("Renderer failed; inspect renderer.log locally.")
                report=json.loads((out/"report.json").read_text(encoding="utf-8"))
                published.add(ident)
                self.answer(200,{"id":ident,"report":report})
            except (OSError,ValueError,RuntimeError,subprocess.SubprocessError):
                self.answer(500,{"error":"Native render failed. Inspect the local output folder and renderer log."})
            finally:
                lock.release()
    with ThreadingHTTPServer(("127.0.0.1",a.port),Handler) as server:
        print("Native Psy Studio: http://"+expected,flush=True)
        try: server.serve_forever()
        except KeyboardInterrupt: pass

if __name__=="__main__":
    main()
