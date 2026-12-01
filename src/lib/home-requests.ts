import {create} from "zustand";

// Things asked of Home from elsewhere (the Help menu): open the New project
// dialog, and start the Story tutorial once that project is open.

export const useHomeRequests = create<{creating: boolean; tutorialAfterCreate: boolean}>(() => ({creating: false, tutorialAfterCreate: false}));

/** Without a project, the tutorial starts in a new one: Home's New project dialog opens first. */
export function startTutorialInNewProject() {
  useHomeRequests.setState({creating: true, tutorialAfterCreate: true});
}
