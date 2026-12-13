import argparse
from getpass import getpass
from uuid import uuid4

from sqlalchemy.dialects.postgresql import insert

from app.auth import hash_password
from app.db import get_engine
from app.models import surveyor_accounts


def create_account(role: str) -> None:
    parser = argparse.ArgumentParser(description=f"Create a {role} account.")
    parser.add_argument("email")
    args = parser.parse_args()
    email = args.email.strip().casefold()
    if (
        len(email) > 254
        or "@" not in email
        or any(character.isspace() for character in email)
    ):
        parser.error("Enter a valid email address")

    password = getpass("Password (at least 12 characters): ")
    if not 12 <= len(password) <= 256:
        parser.error("Use 12–256 characters")
    if password != getpass("Repeat password: "):
        parser.error("Passwords do not match")

    with get_engine().begin() as connection:
        account_id = connection.execute(
            insert(surveyor_accounts)
            .values(
                id=uuid4(),
                email=email,
                password_hash=hash_password(password),
                role=role,
            )
            .on_conflict_do_nothing(index_elements=[surveyor_accounts.c.email])
            .returning(surveyor_accounts.c.id)
        ).scalar_one_or_none()
    if account_id is None:
        parser.exit(1, "That account already exists. No changes made.\n")
    print(f"Created {role} {email}.")


if __name__ == "__main__":
    create_account("surveyor")
