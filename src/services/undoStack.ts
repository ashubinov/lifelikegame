import { bus } from './bus';
import { createUndoStack } from './undo';

/** The app-wide undo/redo stack (Ctrl+Z / Ctrl+Shift+Z, toast buttons). */
export const undoStack = createUndoStack(bus);
