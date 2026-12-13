"""Import one field corridor and its fixed survey points."""

import argparse
from pathlib import Path
from typing import Annotated, Literal
from uuid import UUID

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    ValidationError,
    model_validator,
)
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert

from app.db import get_engine
from app.models import corridors, survey_points
from app.seed import DEMO_ID

Latitude = Annotated[float, Field(strict=True, ge=-90, le=90, allow_inf_nan=False)]
Longitude = Annotated[float, Field(strict=True, ge=-180, le=180, allow_inf_nan=False)]
Label = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=300)
]
RoadSide = Literal[
    "North",
    "North-East",
    "East",
    "South-East",
    "South",
    "South-West",
    "West",
    "North-West",
]
POINT_CODES = {f"P{i:02}" for i in range(1, 11)}


class PointInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    point_code: Annotated[str, StringConstraints(pattern=r"^P(0[1-9]|10)$")]
    latitude: Latitude
    longitude: Longitude
    landmark: Label


class CorridorInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    corridor_id: UUID
    name: Label
    road_side: RoadSide
    geometry_coordinates: Annotated[
        list[tuple[Longitude, Latitude]], Field(min_length=2)
    ]
    points: Annotated[list[PointInput], Field(min_length=10, max_length=10)]

    @model_validator(mode="after")
    def fixed_points(self):
        if self.corridor_id == DEMO_ID or self.corridor_id.int == 0:
            raise ValueError("Use a new corridor UUID; the seed demo UUID is reserved")
        if {point.point_code for point in self.points} != POINT_CODES:
            raise ValueError("Include each fixed point code P01–P10 exactly once")
        if len({(point.latitude, point.longitude) for point in self.points}) != 10:
            raise ValueError("Each fixed point must have a distinct position")
        if len(set(self.geometry_coordinates)) < 2:
            raise ValueError("The corridor line needs at least two distinct positions")
        return self


def import_corridor(data: CorridorInput, *, demo: bool) -> bool:
    if demo and not data.name.casefold().startswith("demo fixture"):
        raise ValueError("A demo fixture name must start with 'DEMO FIXTURE'")
    if not demo and data.name.casefold().startswith(("demo", "test fixture")):
        raise ValueError("Use --demo-fixture for clearly labeled synthetic data")

    values = {
        "id": data.corridor_id,
        "name": data.name,
        "road_side": data.road_side,
        "geometry_coordinates": [list(pair) for pair in data.geometry_coordinates],
        "is_demo": demo,
    }
    points = sorted(
        (
            {
                **point.model_dump(),
                "corridor_id": data.corridor_id,
                "sequence": int(point.point_code[1:]),
            }
            for point in data.points
        ),
        key=lambda point: point["sequence"],
    )
    c, p = corridors.c, survey_points.c
    with get_engine().begin() as connection:
        created = connection.scalar(
            insert(corridors)
            .values(**values)
            .on_conflict_do_nothing(index_elements=[c.id])
            .returning(c.id)
        )
        if created is not None:
            connection.execute(insert(survey_points), points)
            return True

        existing = (
            connection.execute(select(corridors).where(c.id == data.corridor_id))
            .mappings()
            .one()
        )
        old_points = (
            connection.execute(
                select(
                    p.corridor_id,
                    p.point_code,
                    p.sequence,
                    p.latitude,
                    p.longitude,
                    p.landmark,
                )
                .where(p.corridor_id == data.corridor_id)
                .order_by(p.sequence)
            )
            .mappings()
            .all()
        )
        if existing != values or old_points != points:
            raise ValueError(
                "The corridor UUID already exists with different data. No changes were made."
            )
        return False


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("file", type=Path)
    parser.add_argument(
        "--demo-fixture",
        action="store_true",
        help="Import clearly labeled synthetic test data",
    )
    args = parser.parse_args()
    try:
        data = CorridorInput.model_validate_json(args.file.read_bytes())
        created = import_corridor(data, demo=args.demo_fixture)
    except (OSError, ValidationError, ValueError) as error:
        parser.exit(1, f"{error}\n")
    mode = "Demo fixture" if args.demo_fixture else "Real corridor"
    action = "imported" if created else "already matches the file"
    print(f"{mode} {action}: {data.corridor_id} (10 fixed points)")


if __name__ == "__main__":
    main()
