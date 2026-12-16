"""Body tracking for Body Double: MediaPipe Pose plus a few whole-body gestures.

Distances are measured in torso lengths, so gestures behave the same near to or far from the camera.
"""
from dataclasses import dataclass
from math import hypot

import cv2
import mediapipe as mp

SHOULDERS, WRISTS, HIPS, ANKLES = (11, 12), (15, 16), (23, 24), (27, 28)

HANDS_TOGETHER = 0.4    # wrist gap
JUMP_RISE = 0.2         # shoulders above their calibrated height
CROUCH_DROP = 0.35      # shoulders below it


@dataclass
class Calibration:
    """The performer standing upright; heights and lengths are fractions of the frame height."""
    shoulder_y: float
    ankle_y: float
    torso: float


class Body:
    """One tracked person in one frame."""

    def __init__(self, image, world, aspect):
        self.image, self.world, self.aspect = image, world, aspect

    def centre(self, pair):
        a, b = (self.image[i] for i in pair)
        return (a.x + b.x) / 2, (a.y + b.y) / 2

    def length(self, p, q):
        return hypot((p[0] - q[0]) * self.aspect, p[1] - q[1])

    @property
    def torso(self):
        return max(0.05, self.length(self.centre(SHOULDERS), self.centre(HIPS)))

    def calibrate(self):
        return Calibration(self.centre(SHOULDERS)[1], max(self.image[i].y for i in ANKLES), self.torso)

    def hands_together(self):
        left, right = ((self.image[i].x, self.image[i].y) for i in WRISTS)
        return self.length(left, right) < HANDS_TOGETHER * self.torso

    def position(self):
        xs = [self.image[i].x for i in SHOULDERS]
        return "Left" if max(xs) < 0.5 else "Right" if min(xs) > 0.5 else "Center"

    def posture(self, calibration):
        if calibration is None:
            return "Standing"
        rise = (calibration.shoulder_y - self.centre(SHOULDERS)[1]) / calibration.torso
        return "Jumping" if rise > JUMP_RISE else "Crouching" if rise < -CROUCH_DROP else "Standing"


class BodyTracker:
    def __init__(self):
        self._model = mp.solutions.pose.Pose(min_detection_confidence=0.5, min_tracking_confidence=0.5)

    def find(self, frame):
        """Returns the Body in a BGR frame, or None, and draws its skeleton onto the frame."""
        found = self._model.process(cv2.cvtColor(frame, cv2.COLOR_BGR2RGB))
        if not (found.pose_landmarks and found.pose_world_landmarks):
            return None
        mp.solutions.drawing_utils.draw_landmarks(frame, found.pose_landmarks, mp.solutions.pose.POSE_CONNECTIONS)
        height, width = frame.shape[:2]
        return Body(found.pose_landmarks.landmark, found.pose_world_landmarks.landmark, width / height)
