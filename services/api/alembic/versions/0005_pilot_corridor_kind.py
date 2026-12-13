"""Mark demo corridors explicitly."""

import sqlalchemy as sa
from alembic import op

revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "corridors",
        sa.Column("is_demo", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.execute(
        "UPDATE corridors SET is_demo = TRUE WHERE id = 'aec5b400-a4dd-4e9e-b7ba-e1f9778c02b4'"
    )


def downgrade() -> None:
    op.drop_column("corridors", "is_demo")
