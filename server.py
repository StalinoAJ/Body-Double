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

    def do_GET(self):
        # Other websites must not be able to reach the camera feed through the browser.
        host = (self.headers.get("Host") or "").rsplit(":", 1)[0]
        site = self.headers.get("Sec-Fetch-Site", "none")
        path = self.path.split("?")[0]
        if host not in ("127.0.0.1", "localhost") or (path != "/" and site not in ("same-origin", "none")):
            return self.send_error(403)
        try:
            if path == "/":
                page = (HERE / "characters.html").read_bytes()
                self.start("text/html; charset=utf-8", len(page))
                self.wfile.write(page)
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


def frames(source):
    """Yields frames; files loop so a recorded clip can stand in for the webcam."""
    if source is not None:
        still = cv2.imread(source)
        if still is not None:
            while True:
                yield still.copy()
                time.sleep(1 / 30)
    camera = cv2.VideoCapture(0 if source is None else source)
    if source is None:
        camera.set(3, 1280)
        camera.set(4, 960)
    pause = 0 if source is None else 1 / (camera.get(cv2.CAP_PROP_FPS) or 30)
    got_any = False
    try:
        while True:
            began = time.time()
            ok, frame = camera.read()
            if not ok:
                if source is None or not got_any:
                    raise RuntimeError("No picture. Connect a webcam, close other apps using it and allow "
                                       "desktop apps to use the camera in Windows Settings."
                                       if source is None else f"Cannot read {source}")
                camera.set(cv2.CAP_PROP_POS_FRAMES, 0)
                got_any = False
                continue
            got_any = True
            yield frame
            time.sleep(max(0, pause - (time.time() - began)))
    finally:
        camera.release()


def main():
    parser = argparse.ArgumentParser(description="3D characters driven by pose control")
    parser.add_argument("--source", help="video or image file to use instead of the webcam")
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--no-browser", action="store_true")
    args = parser.parse_args()

    server = ThreadingHTTPServer(("127.0.0.1", args.port), Handler)
    server.daemon_threads = True
    threading.Thread(target=server.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{args.port}"
    print(f"3D characters: {url}   (Ctrl+C to quit)", flush=True)
    if not args.no_browser:
        webbrowser.open(url)

    session = Session()
    previous, fps = time.time(), 0.0
    try:
        for frame in frames(args.source):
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
    except RuntimeError as error:
        sys.exit(str(error))
    finally:
        feed.running = False
        server.shutdown()


if __name__ == "__main__":
    main()
