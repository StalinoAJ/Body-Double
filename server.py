"""Streams body tracking to the 3D character page.

    venv\\Scripts\\python server.py                    webcam
    venv\\Scripts\\python server.py --source clip.mp4  video or image file

Pose and gesture logic is in tracking.py.
Everything stays on this computer: the server only listens on 127.0.0.1 and saves nothing.
"""
import argparse
import json
import sys
import threading
import time
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import cv2
from cv2_enumerate_cameras import enumerate_cameras

from tracking import BodyTracker

HERE = Path(__file__).resolve().parent

NUM_FRAMES = 10         # joined-hands frames that trigger calibration
AUTO_CALIBRATE = 20     # frames after someone appears before a first automatic calibration
LOST_FRAMES = 30        # frames without a person before the calibration is dropped


class Session:
    """Follows one performer: calibrates them and turns each frame into a message for the page."""

    def __init__(self):
        self.bodies = BodyTracker()
        self.calibration = None
        self.joined = self.seen = self.lost = 0

    def process(self, frame):
        body = self.bodies.find(frame)
        if body is None:
            self.joined = self.seen = 0
            self.lost += 1
            if self.lost > LOST_FRAMES:
                self.calibration = None
            return {"person": False}

        self.lost = 0
        self.seen += 1
        hands = body.hands_together()
        self.joined = self.joined + 1 if hands else 0
        if self.joined == NUM_FRAMES or (self.calibration is None and self.seen >= AUTO_CALIBRATE):
            self.calibration = body.calibrate()
        c = self.calibration
        return {
            "person": True,
            "aspect": body.aspect,
            "world": [[round(p.x, 4), round(p.y, 4), round(p.z, 4), round(p.visibility, 3)] for p in body.world],
            "image": [[round(p.x, 4), round(p.y, 4)] for p in body.image],
            "calib": c and {"midY": c.shoulder_y, "ankleY": c.ankle_y, "torso": c.torso},
            "position": body.position(),
            "posture": body.posture(c),
            "hands": hands,
        }


class Feed:
    """Latest result, shared between the camera loop and the browser connections."""

    def __init__(self):
        self.cond = threading.Condition()
        self.seq = 0
        self.message = b"{}"
        self.jpeg = b""
        self.running = True

    def publish(self, message, jpeg):
        with self.cond:
            self.seq += 1
            self.message, self.jpeg = message, jpeg
            self.cond.notify_all()

    def wait(self, seen):
        with self.cond:
            self.cond.wait_for(lambda: self.seq != seen or not self.running, timeout=2)
            return self.seq, self.message, self.jpeg


feed = Feed()


class Cameras:
    """The cameras on this PC and which one is wanted."""

    def __init__(self):
        self.wanted = None      # id chosen on the page
        self.current = None     # id in use
        self.fixed = False      # a --source file is playing, so there is nothing to choose

    def list(self):
        """Media Foundation first, then DirectShow for the virtual cameras only it can see."""
        found = []
        for backend in (cv2.CAP_MSMF, cv2.CAP_DSHOW):
            names = {c["name"] for c in found}
            found += [{"id": f"{backend}:{c.index}", "name": c.name}
                      for c in enumerate_cameras(backend) if c.name not in names]
        return found

    def select(self, camera_id):
        if self.fixed or camera_id not in [c["id"] for c in self.list()]:
            return False
        self.wanted = camera_id
        return True

    def frames(self):
        """Yields frames from the wanted camera, or None while it gives no picture."""
        while True:
            if self.wanted is None:
                self.wanted = next((c["id"] for c in self.list()), None)
            self.current = self.wanted
            if self.current is None:
                yield None
                time.sleep(1)
                continue
            backend, index = map(int, self.current.split(":"))
            camera = cv2.VideoCapture(index, backend)
            camera.set(cv2.CAP_PROP_FRAME_WIDTH, 1280)
            camera.set(cv2.CAP_PROP_FRAME_HEIGHT, 960)
            try:
                while self.wanted == self.current:
                    ok, frame = camera.read()
                    if not ok:
                        break
                    yield frame
            finally:
                camera.release()
            if self.wanted == self.current:  # it failed: report it, then try again
                yield None
                time.sleep(1)


cameras = Cameras()


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def start(self, kind, length=None):
        self.send_response(200)
        self.send_header("Content-Type", kind)
        self.send_header("Cache-Control", "no-store")
        if length is not None:
            self.send_header("Content-Length", str(length))
        self.end_headers()

    def allowed(self, path):
        """Other websites must not be able to reach the camera through the browser."""
        host = (self.headers.get("Host") or "").rsplit(":", 1)[0]
        site = self.headers.get("Sec-Fetch-Site", "none")
        return host in ("127.0.0.1", "localhost") and (path == "/" or site in ("same-origin", "none"))

    def send_json(self, value):
        body = json.dumps(value).encode()
        self.start("application/json", len(body))
        self.wfile.write(body)

    def do_POST(self):
        path = self.path.split("?")[0]
        if not self.allowed(path) or self.headers.get("Content-Type") != "application/json":
            return self.send_error(403)
        if path != "/select":
            return self.send_error(404)
        try:
            wanted = json.loads(self.rfile.read(min(int(self.headers.get("Content-Length", 0)), 1000)))["id"]
        except (ValueError, KeyError, TypeError):
            return self.send_error(400)
        self.send_json({"ok": cameras.select(wanted)})

    def do_GET(self):
        path = self.path.split("?")[0]
        if not self.allowed(path):
            return self.send_error(403)
        try:
            if path == "/":
                page = (HERE / "characters.html").read_bytes()
                self.start("text/html; charset=utf-8", len(page))
                self.wfile.write(page)
            elif path == "/cameras":
                self.send_json({"cameras": [] if cameras.fixed else cameras.list(),
                                "current": cameras.wanted, "fixed": cameras.fixed})
            elif path == "/pose":
                self.start("text/event-stream")
                self.stream(lambda msg, jpg: b"data: " + msg + b"\n\n")
            elif path == "/camera":
                self.start("multipart/x-mixed-replace; boundary=frame")
                self.stream(lambda msg, jpg: b"--frame\r\nContent-Type: image/jpeg\r\nContent-Length: "
                            + str(len(jpg)).encode() + b"\r\n\r\n" + jpg + b"\r\n")
            else:
                self.send_error(404)
        except (ConnectionError, TimeoutError):
            pass  # the tab was closed

    def stream(self, encode):
        seen = 0
        while feed.running:
            seq, message, jpeg = feed.wait(seen)
            if seq != seen:
                seen = seq
                self.wfile.write(encode(message, jpeg))
                self.wfile.flush()


def file_frames(source):
    """Loops a video or image file, standing in for the webcam."""
    still = cv2.imread(source)
    while still is not None:
        yield still.copy()
        time.sleep(1 / 30)
    video = cv2.VideoCapture(source)
    pause = 1 / (video.get(cv2.CAP_PROP_FPS) or 30)
    played = False
    while True:
        began = time.time()
        ok, frame = video.read()
        if ok:
            played = True
            yield frame
            time.sleep(max(0, pause - (time.time() - began)))
        elif played:
            video.set(cv2.CAP_PROP_POS_FRAMES, 0)
            played = False
        else:
            raise RuntimeError(f"Cannot read {source}")


class Server(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = False  # on Windows, reuse would let two copies share one port


def open_server(port):
    """Uses the first free port from the given one upwards."""
    for candidate in range(port, port + 20):
        try:
            return Server(("127.0.0.1", candidate), Handler)
        except OSError:
            continue
    raise RuntimeError(f"No free port between {port} and {port + 19}.")


def main():
    parser = argparse.ArgumentParser(description="3D characters driven by pose control")
    parser.add_argument("--source", help="video or image file to use instead of the webcam")
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--no-browser", action="store_true")
    args = parser.parse_args()

    server = open_server(args.port)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{server.server_port}"
    print(f"3D characters: {url}   (close this window to stop the camera)", flush=True)
    if not args.no_browser:
        webbrowser.open(url)

    session = Session()
    cameras.fixed = args.source is not None
    previous, fps, camera = time.time(), 0.0, None
    try:
        for frame in file_frames(args.source) if args.source else cameras.frames():
            if frame is None:
                problem = "No picture from this camera" if cameras.current else "No camera found"
                feed.publish(json.dumps({"person": False, "problem": problem}).encode(), feed.jpeg)
                continue
            if camera != cameras.current:  # a new viewpoint needs a new calibration
                camera, session.calibration, session.seen = cameras.current, None, 0
            picture = cv2.flip(frame, 1)  # mirrored
            message = session.process(picture)
            now = time.time()
            fps += (1 / max(now - previous, 1e-3) - fps) * 0.1
            previous = now
            message["fps"] = round(fps, 1)
            small = cv2.resize(picture, (480, int(480 * picture.shape[0] / picture.shape[1])))
            jpeg = cv2.imencode(".jpg", small, [cv2.IMWRITE_JPEG_QUALITY, 75])[1].tobytes()
            feed.publish(json.dumps(message).encode(), jpeg)
    except KeyboardInterrupt:
        pass
    finally:
        feed.running = False
        server.shutdown()


if __name__ == "__main__":
    try:
        main()
    except RuntimeError as problem:
        print(f"\n{problem}", flush=True)
        if getattr(sys, "frozen", False) and sys.stdin and sys.stdin.isatty():
            input("\nPress Enter to close.")  # a double-clicked exe would vanish with its message
        sys.exit(1)
