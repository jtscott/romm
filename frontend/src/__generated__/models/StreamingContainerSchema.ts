/* generated using openapi-typescript-codegen -- do not edit */
/* istanbul ignore file */
/* tslint:disable */
/* eslint-disable */
import type { SlotCapabilitiesSchema } from './SlotCapabilitiesSchema';
/**
 * One emulator a platform can stream with, as the play screen needs it. A platform's default comes first.
 */
export type StreamingContainerSchema = {
    /**
     * The slug of the platform the container serves.
     */
    platform: string;
    host: string;
    /**
     * The display name of the container.
     */
    label: string;
    capabilities: SlotCapabilitiesSchema;
    emulator: string;
    /**
     * The libretro core the platform asks for, or null for the broker's default. A claim names it along with the emulator.
     */
    core?: (string | null);
    /**
     * Another emulator whose newest archive boots here when this one has none.
     */
    adopts_saves_of?: (string | null);
    supports_memory_cards: boolean;
    supports_save_picker: boolean;
    /**
     * Whether a resumed state comes from the newest saves archive rather than the state picked.
     */
    resumes_from_archive: boolean;
    supports_live_states: boolean;
    /**
     * The kinds of files from other emulators, saves or states, that the broker can import. Empty when the broker declares none or does not answer.
     */
    import_kinds: Array<'save' | 'state'>;
};

