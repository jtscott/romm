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
    containers_for_platform,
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
            " claimed. Required for a desktop session or a container outside"
            " the platform's first pool. If left out, the server picks your own"
            " game session in that pool, or for an admin the only other active"
            " session. It returns 409 if more than one session matches."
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
    request: Request, rom_id: int
) -> tuple[Rom, list[ResolvedContainer]]:
    """The ROM and the containers serving its platform, or else a 404 (the same one
    for a hidden ROM, so its id can't launch it)."""
    rom = visible_rom_or_404(request, db_rom_handler.get_rom(rom_id), "ROM not found")
    platform = rom.platform_slug
    candidates = containers_for_platform(platform)
    if not candidates:
        raise HTTPException(
            status_code=404,
            detail=f"No streaming container configured for platform '{platform}'",
        )
    return rom, candidates
