from datetime import date, datetime, time
from uuid import UUID, uuid5
from zoneinfo import ZoneInfo

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert

from app.db import get_engine
from app.models import corridors, observations, survey_points

DEMO_ID = UUID("aec5b400-a4dd-4e9e-b7ba-e1f9778c02b4")
DEMO_NAME = "DEMO — Synthetic practice corridor"
DEMO_DATE = date(2026, 6, 1)


def main() -> None:
    coordinates = [
        [round(80.32000 + index * 0.00010, 5), 26.45000] for index in range(10)
    ]
    demo_points = [
        {
            "corridor_id": DEMO_ID,
            "point_code": f"P{sequence:02}",
            "sequence": sequence,
            "latitude": latitude,
            "longitude": longitude,
            "landmark": f"Demo marker {sequence:02}",
        }
        for sequence, (longitude, latitude) in enumerate(coordinates, start=1)
    ]
    with get_engine().begin() as connection:
        connection.execute(
            insert(corridors)
            .values(
                id=DEMO_ID,
                name=DEMO_NAME,
                road_side="North",
                is_demo=True,
                geometry_coordinates=[coordinates[0], coordinates[-1]],
            )
            .on_conflict_do_nothing(index_elements=[corridors.c.id])
        )
        stored = connection.execute(
            select(corridors.c.name, corridors.c.is_demo).where(
                corridors.c.id == DEMO_ID
            )
        ).one()
        if (stored.name, stored.is_demo) != (DEMO_NAME, True):
            print("The reserved demo ID is in use. No changes made.")
            return

        connection.execute(insert(survey_points).on_conflict_do_nothing(), demo_points)
        points = connection.execute(
            select(survey_points.c.id, survey_points.c.point_code).where(
                survey_points.c.corridor_id == DEMO_ID,
                survey_points.c.point_code.in_(
                    [point["point_code"] for point in demo_points]
                ),
            )
        )

        ist = ZoneInfo("Asia/Kolkata")
        readings = []
        for point_id, code in points:
            sequence = int(code[1:])
            for slot, hour in (("morning", 8), ("evening", 17)):
                if code == "P10" and slot == "evening":
                    continue  # Demonstrates a slot with no observation.
                width = 130 + sequence * 6 if slot == "morning" else 145 - sequence * 4
                blockage = "Temporary barrier" if width < 120 else None
                if slot == "morning" and code == "P01":
                    width, blockage = 0, "Temporary barrier"
                if slot == "morning" and code == "P02":
                    width = None
                readings.append(
                    {
                        "id": uuid5(DEMO_ID, f"{DEMO_DATE}:{code}:{slot}"),
                        "survey_point_id": point_id,
                        "captured_at": datetime.combine(
                            DEMO_DATE, time(hour, sequence), ist
                        ),
                        "time_slot": slot,
                        "usable_width_cm": width,
                        "public_photo_url": None,
                        "blockage_label": blockage,
                        "publication_status": "published",
                        "is_demo": True,
                    }
                )
        if readings:
            connection.execute(
                insert(observations).on_conflict_do_nothing(
                    index_elements=[observations.c.id]
                ),
                readings,
            )
    print(f"Demo seed finished for {DEMO_DATE} (IST).")


if __name__ == "__main__":
    main()
