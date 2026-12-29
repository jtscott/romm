"""Request limits and helpers more than one group of streaming routes uses."""

from typing import Annotated, Any

from fastapi import HTTPException, Query, Request, status

from handler.auth.dependencies import (
    visible_rom_or_404,
)
from handler.database import (
    db_rom_handler,
)
from islands.streaming.config import (
    CONTAINER_NAME_MAX_LENGTH,
    ResolvedContainer,
    container_for_session,
    containers_for_choice,
    containers_serving,
)
from islands.streaming.session_store import StreamingSession
from models.rom import Rom
from utils.m3u import playlist_files

CLAIMED_AT_MAX_LENGTH = 64


# Errors from resolving the claim a session route acts on.
CLAIM_ERRORS: dict[int | str, dict[str, Any]] = {
    status.HTTP_403_FORBIDDEN: {
        "description": "Another user holds the session, and the caller is not an admin."
    },
    status.HTTP_404_NOT_FOUND: {
        "description": "No container with the given key serves this platform."
    },
    status.HTTP_409_CONFLICT: {
        "description": "Several sessions are active on the platform, none of them belonging to the admin caller, and the request names no container."
    },
}


# A claim is named by its container and the stamp it was taken at.
ContainerQuery = Annotated[
    str | None,
    Query(
        alias="container",
        max_length=CONTAINER_NAME_MAX_LENGTH,
        description=(
            "The key of the container, as returned when the session was"
            " claimed. Required for a desktop session. If left out, the server"
            " picks your own game session on the platform, or for an admin the"
            " only other active session. It returns 409 if more than one session"
            " matches."
        ),
    ),
]


ClaimedAtQuery = Annotated[
    str | None,
    Query(
        max_length=CLAIMED_AT_MAX_LENGTH,
        description=(
            "The `claimed_at` value returned when the session was claimed. The"
            " request is ignored if another claim has replaced it. Omit it to"
            " act on whatever is running."
        ),
    ),
]


EMULATOR_MAX_LENGTH = 100

EmulatorQuery = Annotated[
    str | None,
    Query(
        max_length=EMULATOR_MAX_LENGTH,
        description=(
            "The emulator to stream with, as GET /streaming/config lists it. If"
            " left out, the platform's default."
        ),
    ),
]

CoreQuery = Annotated[
    str | None,
    Query(
        max_length=EMULATOR_MAX_LENGTH,
        description="The core listed with that emulator, if it lists one.",
    ),
]


def running_container_label(
    grouped: dict[str, list[ResolvedContainer]],
    container_key: str,
    session: StreamingSession,
) -> str | None:
    """What to call a container: its own label, or without one the label of the
    entry its session runs, as a join names it. An empty session, an idle
    container's, gets the first entry's."""
    entry = container_for_session(grouped, container_key, session)
    if entry is None:
        return None
    return grouped[container_key][0].container_label or entry.label


def swappable_disc_file_ids(rom: Rom) -> set[int]:
    """The rom files that are valid swap targets: the ROM's playlist entries."""
    return {f.id for f in playlist_files(rom.files)}


def streamable_rom(
    request: Request,
    rom_id: int,
    emulator: str | None = None,
    core: str | None = None,
) -> tuple[Rom, list[ResolvedContainer]]:
    """The ROM and the containers playing its platform on the chosen emulator.

    Raises:
        HTTPException: 404 when no container serves the platform (the same one
            for a hidden ROM, so its id can't launch it), 400 when the platform
            does not offer that emulator and core.
    """
    rom = visible_rom_or_404(request, db_rom_handler.get_rom(rom_id), "ROM not found")
    platform = rom.platform_slug
    candidates = containers_for_choice(platform, emulator, core)
    if not candidates and not containers_serving(platform):
        raise HTTPException(
            status_code=404,
            detail=f"No streaming container configured for platform '{platform}'",
        )
    # Never another emulator instead: it would not find the player's saves.
    if not candidates:
        raise HTTPException(
            status_code=400,
            detail=f"That emulator is not available for platform '{platform}'",
        )
    return rom, candidates
