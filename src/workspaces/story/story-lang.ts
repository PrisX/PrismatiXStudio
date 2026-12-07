import {createContext, useContext} from "react";

// The language of the open scene's text (its locale in the project, e.g.
// zh-TW or ja-JP). The story's own words carry it as their `lang`, so Han
// characters take that language's shapes whatever the interface language is
// (styles/globals.css, --font-cjk); the Studio's labels around them keep the
// interface's.

export const StoryLang = createContext<string | undefined>(undefined);

export const useStoryLang = () => useContext(StoryLang);
