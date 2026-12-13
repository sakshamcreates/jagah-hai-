"""Opt-in checks. Run only with WALKABILITY_TEST_DATABASE=1 on a disposable DB."""

import os
import unittest
from datetime import datetime
from uuid import uuid4

from sqlalchemy import func, select

from app.db import get_engine
from app.models import (
    observations,
    segment_points,
    street_segments,
    survey_points,
    vending_spots,
)
from app.public import IST
from app.seed import DEMO_ID
from app.seed_walkability import DEMO_DATE
from app.seed_walkability import main as seed
from app.walkability import walkability


@unittest.skipUnless(
    os.getenv("WALKABILITY_TEST_DATABASE") == "1", "Requires disposable PostgreSQL"
)
class DatabaseTest(unittest.TestCase):
    def test_repeatability_and_public_projection(self):
        seed()

        def counts():
            with get_engine().connect() as c:
                return [
                    c.scalar(select(func.count()).select_from(t))
                    for t in [
                        street_segments,
                        segment_points,
                        observations,
                        vending_spots,
                    ]
                ]

        before = counts()
        seed()
        self.assertEqual(counts(), before)
        result = walkability(DEMO_ID, DEMO_DATE)
        self.assertEqual(len(result["segments"]), 10)
        self.assertEqual(len(result["spots"]), 2)
        self.assertAlmostEqual(
            sum(s["length_m"] for s in result["segments"]), 100, places=5
        )
        self.assertEqual(
            {s["slots"]["morning"]["band"] for s in result["segments"]},
            {"green", "yellow", "orange", "red", "purple", "grey"},
        )
        self.assertEqual(result["segments"][0]["slots"]["morning"]["score"], 0)
        self.assertEqual(
            result["segments"][1]["slots"]["morning"]["state"], "not_measured"
        )
        self.assertEqual(result["segments"][9]["slots"]["morning"]["state"], "absent")
        for a, b in zip(result["segments"], result["segments"][1:]):
            self.assertEqual(a["end"], b["start"])
        for s in result["segments"]:
            self.assertEqual(len(s["points"]), 1)
            self.assertLessEqual(s["start"][0], s["points"][0]["longitude"])
            self.assertGreaterEqual(s["end"][0], s["points"][0]["longitude"])
        self.assertNotIn("private_photo", str(result))
        self.assertNotIn("authority_source", str(result))

    def test_pending_private_inventory_and_date_boundaries(self):
        seed()
        ids = [uuid4() for _ in range(4)]
        with get_engine().begin() as c:
            point = c.scalar(
                select(survey_points.c.id).where(
                    survey_points.c.corridor_id == DEMO_ID,
                    survey_points.c.point_code == "P01",
                )
            )
            c.execute(
                observations.insert(),
                [
                    {
                        "id": ids[0],
                        "survey_point_id": point,
                        "captured_at": datetime(2026, 6, 2, 23, 59, tzinfo=IST),
                        "time_slot": "morning",
                        "usable_width_cm": 149,
                        "publication_status": "pending",
                        "is_demo": True,
                    },
                    {
                        "id": ids[1],
                        "survey_point_id": point,
                        "captured_at": datetime(2026, 6, 3, 0, 0, tzinfo=IST),
                        "time_slot": "morning",
                        "usable_width_cm": 149,
                        "publication_status": "published",
                        "is_demo": True,
                    },
                ],
            )
            c.execute(
                vending_spots.insert().values(
                    code="TEST-PRIVATE",
                    landmark="Private inventory",
                    locality="Test",
                    latitude=26.45,
                    longitude=80.32,
                    footprint_width_cm=100,
                    footprint_depth_cm=100,
                    permitted_start=540,
                    permitted_end=600,
                    availability="unverified",
                    authority_source="PRIVATE REFERENCE",
                    is_demo=True,
                    public_display=False,
                )
            )
        try:
            result = walkability(DEMO_ID, DEMO_DATE)
            self.assertEqual(result["segments"][0]["slots"]["morning"]["score"], 0)
            self.assertEqual(len(result["spots"]), 2)
            self.assertNotIn("PRIVATE REFERENCE", str(result))
            # Equal timestamps resolve deterministically to descending UUID.
            with get_engine().begin() as c:
                c.execute(
                    observations.insert(),
                    [
                        {
                            "id": ident,
                            "survey_point_id": point,
                            "captured_at": datetime(2026, 6, 2, 12, 0, tzinfo=IST),
                            "time_slot": "morning",
                            "usable_width_cm": w,
                            "publication_status": "published",
                            "is_demo": True,
                        }
                        for ident, w in [(ids[2], 60), (ids[3], 90)]
                    ],
                )
            expected = 60 if ids[2].int > ids[3].int else 90
            self.assertEqual(
                walkability(DEMO_ID, DEMO_DATE)["segments"][0]["slots"]["morning"][
                    "observation"
                ]["usable_width_cm"],
                expected,
            )
        finally:
            with get_engine().begin() as c:
                c.execute(observations.delete().where(observations.c.id.in_(ids)))
                c.execute(
                    vending_spots.delete().where(vending_spots.c.code == "TEST-PRIVATE")
                )
