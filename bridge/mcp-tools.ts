// The tools PrismatiX Studio offers an AI assistant over the Model Context
// Protocol (bridge/mcp-server.ts). This file is data only: names, the
// descriptions a model reads, JSON Schemas of the arguments and the MCP
// annotations. Every call is carried to the Studio's page, which runs it
// with the same operations its own interface uses (src/lib/mcp/tools.ts).
// The two sides are checked to name the same tools (tests/mcp/tools.test.ts).
//
// Descriptions are read by a model: they say what an id is, which unit a
// number is in, what comes back and how a call fails.

export interface McpToolDefinition {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations: {readOnlyHint?: boolean; destructiveHint?: boolean; idempotentHint?: boolean; openWorldHint?: boolean};
  /** Asks the author in the Studio before it runs. */
  asks?: boolean;
}

const scene = {
  type: "string",
  minLength: 1,
  maxLength: 400,
  description: "The scene: its id from get_project_structure (for example \"chapter1\"), or the project-relative path of its .pxstory file (for example \"Story/chapter1.pxstory\").",
};

const line = (what: string) => ({type: "integer", minimum: 1, maximum: 10_000_000, description: `${what} (1-based line number in the revision you read).`});

const language = {
  type: "string",
  enum: ["en", "ja", "zh-TW", "zh-CN"],
  description: "Language for labels and problem texts. Default \"en\".",
};

const args = {
  type: "object",
  description: "Command arguments by parameter name (see list_commands), values as the Story writes them: \"street\", \"400ms\", \"left\", \"true\". Positional parameters are also given by name; the Studio writes them in the right place.",
  additionalProperties: {type: ["string", "number", "boolean"]},
};

/** A condition, written by the Studio from clauses or given as an expression. */
const condition = {
  description: "A condition: {all: [clauses]} (every clause holds) or {any: [clauses]} (one holds), each clause {variable, is, value?}; `is` is one of is, isNot, greater, atLeast, less, atMost (numbers), isTrue, isFalse (yes/no), contains, notContains (lists). Or an expression as the Story writes it, for example \"金錢 >= 100 && !已見面\".",
  oneOf: [
    {type: "string", maxLength: 2000},
    {
      type: "object",
      properties: {
        all: {type: "array", minItems: 1, maxItems: 20, items: {type: "object"}},
        any: {type: "array", minItems: 1, maxItems: 20, items: {type: "object"}},
      },
    },
  ],
};

/** One line or block to write, structured; the Studio writes the Story syntax and indentation. */
const item = {
  type: "object",
  description: [
    "A line to write. `type` is one of:",
    "\"say\" {speaker: a character's alias or the name the scene already uses for them, text, expression?, position?} a line of dialogue;",
    "\"narration\" {text};",
    "\"command\" {name: a command from list_commands, args?, result?: a variable that keeps what the command gives, when list_commands shows a result}; stage depth and camera moves: {name: \"depth\", args: {target: \"bg\", value: \"far\"}}, {name: \"camera\", args: {move: \"push-in\", target: \"koharu\"}}; a performance: {name: \"perform\", args: {name: \"reveal\", who: \"shirone\"}} with the parameters list_performances gives;",
    "\"variable\" {name, valueType: integer|number|string|boolean|list|table, value?, min?, max?: a number's range, profile?: true to keep it across play-throughs} declares a Story variable (put it near the top of the scene that first uses it);",
    "\"set\" {variable, then one of: to (a value), add, subtract, multiply (numbers), toggle: true (yes/no), listAdd, listRemove (an item), listClear: true} changes a variable;",
    "\"if\" {when: a condition, items, elseIf?: [{when, items}], else?: items} lines that play only when the condition holds;",
    "\"label\" {name: no spaces or brackets} a place jumps can go to;",
    "\"choice\" {options: [{text, items?: lines inside the branch, jump?: label or \"scene:label\" to go to instead, condition?: a condition (as in \"if\") for showing the option}] (2 to 12 options), args?: [choice] arguments such as duration};",
    "\"comment\" {text}; \"blank\" {}; \"raw\" {lines: Story source lines, only for what the other types cannot write}.",
  ].join(" "),
  properties: {
    type: {type: "string", enum: ["say", "narration", "command", "variable", "set", "if", "label", "choice", "comment", "blank", "raw"]},
    speaker: {type: "string", maxLength: 200},
    text: {type: "string", maxLength: 20_000},
    expression: {type: "string", maxLength: 200},
    position: {type: "string", maxLength: 100},
    name: {type: "string", maxLength: 200},
    args,
    options: {
      type: "array",
      minItems: 1,
      maxItems: 12,
      items: {
        type: "object",
        properties: {
          text: {type: "string", minLength: 1, maxLength: 2000},
          jump: {type: "string", maxLength: 400},
          condition,
          items: {type: "array", maxItems: 500, items: {type: "object"}},
        },
        required: ["text"],
      },
    },
    lines: {type: "array", maxItems: 2000, items: {type: "string", maxLength: 20_000}},
    result: {type: "string", maxLength: 200},
    valueType: {type: "string", enum: ["integer", "number", "string", "boolean", "list", "table"]},
    value: {type: ["string", "number", "boolean"]},
    min: {type: "number"},
    max: {type: "number"},
    profile: {type: "boolean"},
    variable: {type: "string", maxLength: 200},
    to: {type: ["string", "number", "boolean"]},
    add: {type: "number"},
    subtract: {type: "number"},
    multiply: {type: "number"},
    toggle: {type: "boolean"},
    listAdd: {type: ["string", "number"]},
    listRemove: {type: ["string", "number"]},
    listClear: {type: "boolean"},
    when: condition,
    items: {type: "array", maxItems: 2000, items: {type: "object"}},
    elseIf: {type: "array", maxItems: 20, items: {type: "object", properties: {when: condition, items: {type: "array", items: {type: "object"}}}}},
    else: {type: "array", maxItems: 2000, items: {type: "object"}},
  },
  required: ["type"],
};

const items = {type: "array", minItems: 1, maxItems: 2000, items: item};

const operation = {
  type: "object",
  description: [
    "One change. `op` is one of:",
    "\"insert\" {after: line (0 = at the top), items} writes new lines after the block that holds that line;",
    "\"replace\" {from, to?, items} replaces the whole blocks covering lines from..to;",
    "\"delete\" {from, to?} deletes the whole blocks covering lines from..to (a choice or [if] goes only when every line of it is in the range);",
    "\"move\" {from, to?, after} moves those blocks after line `after` (0 = to the top); the lines keep their save identities;",
    "\"set_args\" {line, args: {name: value, or null to remove}} changes a command's arguments;",
    "\"set_text\" {line, text, speaker?} changes a dialogue or narration line's words (and speaker);",
    "\"stage\" {line, action: \"place\"|\"show\"|\"hide\"|\"expression\"|\"background\", character?, position?, expression?, asset?} changes the stage at that line the way the Studio's stage does.",
  ].join(" "),
  properties: {
    op: {type: "string", enum: ["insert", "replace", "delete", "move", "set_args", "set_text", "stage"]},
    after: {type: "integer", minimum: 0, maximum: 10_000_000},
    from: {type: "integer", minimum: 1, maximum: 10_000_000},
    to: {type: "integer", minimum: 1, maximum: 10_000_000},
    line: {type: "integer", minimum: 1, maximum: 10_000_000},
    items,
    args: {type: "object", additionalProperties: {type: ["string", "number", "boolean", "null"]}},
    text: {type: "string", maxLength: 20_000},
    speaker: {type: "string", maxLength: 200},
    action: {type: "string", enum: ["place", "show", "hide", "expression", "background"]},
    character: {type: "string", maxLength: 200},
    position: {type: "string", maxLength: 100},
    expression: {type: "string", maxLength: 200},
    asset: {type: "string", maxLength: 400},
  },
  required: ["op"],
};

const revision = {type: "string", minLength: 1, maxLength: 100, description: "The revision you read (from read_story, read_screen or read_pack_data). An edit to anything that changed since is refused with error `conflict`; read again and redo it."};

const noArgs = {type: "object", properties: {}, additionalProperties: false};

export const mcpTools: McpToolDefinition[] = [
  {
    name: "get_studio_context",
    title: "What the author has open",
    description: "The open project (name, languages, screen size), the workspace on screen, the scene and lines the author has selected in the Story editor (with their text), the screen open in Screens, how many problems the project has, and your recent changes the author has not kept or reverted yet. Call it first, and again when the author says \"here\" or \"this line\". Fails with `no-project` when no project is open with the AI assistant on.",
    inputSchema: noArgs,
    annotations: {readOnlyHint: true, idempotentHint: true, openWorldHint: false},
  },
  {
    name: "get_project_structure",
    title: "Project structure",
    description: "Lists what the project contains: scenes (id, title, chapter, file, line count), labels per scene, characters (alias used in the Story, display name, colour, expressions), variables (name, type, initial value, where declared), assets (project-relative path and kind: image, audio, video, font, portrait), installed packs (id, version, commands), screens (key, file, whether the Studio can lay it out) and project settings. Use the ids and paths it returns in the other tools.",
    inputSchema: {
      type: "object",
      properties: {
        include: {type: "array", items: {type: "string", enum: ["scenes", "labels", "characters", "variables", "assets", "packs", "screens", "settings"]}, description: "Sections to return. Default: all but assets."},
        assetKind: {type: "string", enum: ["image", "audio", "video", "font", "portrait", "other"], description: "Only assets of this kind."},
        assetFolder: {type: "string", maxLength: 400, description: "Only assets under this project-relative folder, for example \"Assets/bg\"."},
        limit: {type: "integer", minimum: 1, maximum: 2000, description: "Most assets to list (default 300); the answer says how many there are."},
      },
      additionalProperties: false,
    },
    annotations: {readOnlyHint: true, idempotentHint: true, openWorldHint: false},
  },
  {
    name: "list_commands",
    title: "Story command catalogue",
    description: "The Story commands this project can use: built-in ones, those of installed packs and the author's own commands, each with its label, family (text, stage, audio, flow, effect, system) and a one-line description. With `command`, the full detail of that command: every parameter with its label, kind (asset of a category, character, expression, position, depth, performance, duration in ms or s such as \"400ms\", number with its unit and range, boolean, a list of allowed values...), whether it is required, its default and whether it is written without its name; `note` for camera, depth and perform; `result` when the command gives a value a variable can keep, and `skippedInPreview` when the Studio's preview does not run it. Unknown command: error `unknown-command`.",
    inputSchema: {
      type: "object",
      properties: {
        command: {type: "string", maxLength: 200, description: "A command name, for example \"bg\" or \"tips.unlock\"."},
        language,
      },
      additionalProperties: false,
    },
    annotations: {readOnlyHint: true, idempotentHint: true, openWorldHint: false},
  },
  {
    name: "list_performances",
    title: "Performances",
    description: "The performances a [perform] line can play: timelines of camera, depth, shake, flash and other stage steps. The six stock ones (impact, heartbeat, reveal, flashback-in, flashback-out, tension) and the project's own .pxperform files, each with its name, label and description in `language`, parameters (name, kind who/number/color/text, label, required or default), length in ms, number of steps and source (built-in, or project with its file), plus the problems in the performance files. When the project's code may not run, only the stock names come back (`parametersKnown: false`).",
    inputSchema: {type: "object", properties: {language}, additionalProperties: false},
    annotations: {readOnlyHint: true, idempotentHint: true, openWorldHint: false},
  },
  {
    name: "read_story",
    title: "Read a scene",
    description: "Reads lines of a scene as blocks: each with its first line and last line (1-based), kind (say, speaker, narration, command, label, choice, option, choiceEnd, comment, blank), depth inside choices, speaker, text, command name and arguments, and for options their text, jump target and condition (with `when`, the condition as clauses, when it is one the Studio's condition builder shows; [if] lines have it too). Also the source text of those lines and the scene's `revision`, which edit_story needs. Indentation is never significant; the Studio writes it. Reads the text the Studio holds, unsaved edits included. At most 400 lines per call.",
    inputSchema: {
      type: "object",
      properties: {
        scene,
        fromLine: {type: "integer", minimum: 1, maximum: 10_000_000, description: "First line to read (1-based, default 1)."},
        toLine: {type: "integer", minimum: 1, maximum: 10_000_000, description: "Last line to read (default fromLine + 199)."},
      },
      required: ["scene"],
      additionalProperties: false,
    },
    annotations: {readOnlyHint: true, idempotentHint: true, openWorldHint: false},
  },
  {
    name: "edit_story",
    title: "Edit a scene",
    description: "Changes a scene with the Story editor's own operations: insert, replace, delete and move whole blocks, change a command's arguments or a line's words, and change the stage. All line numbers refer to `revision`; operations apply in order and the Studio follows the lines as earlier operations shift them. The whole call is one undo step for the author and is marked in the Studio as changed by AI until the author keeps or reverts it. Save identities of lines are kept (moves keep them; edited lines keep theirs). A [camera], [depth] or [perform] the engine would refuse is refused here (a move with x/y/zoom values, an unknown performance or its missing parameter). Refused, with nothing written, when: the revision is stale (`conflict`), the author is typing in one of those lines (`author-editing`), an operation would put a line under another speaker or branch, or break a choice (`refused`, with the reason), or a line number is outside the scene (`bad-line`). Returns the new revision, the lines each operation wrote in the new text, and the problems the check now finds in this scene.",
    inputSchema: {
      type: "object",
      properties: {
        scene,
        revision,
        operations: {type: "array", minItems: 1, maxItems: 200, items: operation},
      },
      required: ["scene", "revision", "operations"],
      additionalProperties: false,
    },
    annotations: {readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false},
  },
  {
    name: "create_scene",
    title: "New scene",
    description: "Creates a scene (a .pxstory file per game language) and lists it in the story index, in `chapter` after the scene `after` (default: at the end of the last chapter). The new scene holds a `*top` label and a jump to the next scene; read_story it before editing. `id`: letters, digits, _ or -, unique. One undo step. Fails with `exists` when the id is taken.",
    inputSchema: {
      type: "object",
      properties: {
        id: {type: "string", pattern: "^[A-Za-z][A-Za-z0-9_-]{0,63}$"},
        title: {type: "string", maxLength: 200},
        chapter: {type: "string", maxLength: 200, description: "A chapter id from get_project_structure."},
        after: {type: "string", maxLength: 200, description: "The scene id to place it after."},
      },
      required: ["id"],
      additionalProperties: false,
    },
    annotations: {readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false},
  },
  {
    name: "edit_character",
    title: "Edit or add a character",
    description: "Changes a character the way the Cast workspace does: display name, name colour (#RRGGBB), default expression, and expressions added from images already in the project (project-relative paths, for example \"Assets/characters/aoi/smile.png\"). With `create: true` makes a new character with that alias (the name used in the Story, letters, digits, _ or -). One undo step in Cast; marked as changed by AI. Fails with `unknown-character`, `exists` or `bad-path`.",
    inputSchema: {
      type: "object",
      properties: {
        alias: {type: "string", pattern: "^[A-Za-z0-9_][A-Za-z0-9_-]{0,63}$"},
        create: {type: "boolean"},
        displayName: {type: "string", maxLength: 200},
        color: {type: "string", pattern: "^#[0-9A-Fa-f]{6}$"},
        defaultExpression: {type: "string", maxLength: 200},
        addExpressions: {
          type: "array",
          maxItems: 100,
          items: {type: "object", properties: {name: {type: "string", minLength: 1, maxLength: 200}, image: {type: "string", minLength: 1, maxLength: 400}}, required: ["name", "image"], additionalProperties: false},
        },
      },
      required: ["alias"],
      additionalProperties: false,
    },
    annotations: {readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false},
  },
  {
    name: "read_screen",
    title: "Read a screen",
    description: "Without `screen`: the project's screens (key, file, whether the Studio lays it out; `place` for a screen that fills a place) and `places`: where controls can be added to screens without changing them (the quick menu, the HUD corner, the title menu, the settings' extra row, and places the project's screens mark), each with its name in `language` and the screens that fill it (add_to_place adds there). With `screen` (a key such as \"title\" or \"save\"): its layout as a tree of nodes, each with its `id` (use it in edit_screen), type (Text, Button, Image, Stack...), name and properties (x, y, width, height in pixels of the game's screen; text; colours as #RRGGBB), plus the layout's `revision`, and `data`: what the screen can show and test (each Story variable's paths by field, such as its value, its text or a ranged number's percent; what extensions publish, with their descriptions; the Player's own data). Screens written as code have no layout: error `code-screen`.",
    inputSchema: {
      type: "object",
      properties: {screen: {type: "string", maxLength: 200}, language: {type: "string", maxLength: 20, description: "Language of the place names: zh-TW, zh-CN, ja or en (default en)."}},
      additionalProperties: false,
    },
    annotations: {readOnlyHint: true, idempotentHint: true, openWorldHint: false},
  },
  {
    name: "add_to_place",
    title: "Add a control to a place",
    description: "Adds a button, text, meter or picture to a place listed by read_screen (`place`, such as \"hud.quick-menu\" or \"title.menu\"): it goes into the place's own screen (made on first use and listed in the project's uiSlots), styled like the place's row, so the stock or preset screen stays as it is. Returns that screen's key, the new node's id and the screen's revision; set its text, action (onClick), visibleWhen or binding with edit_screen. `language`: the language of the new control's text. Marked as changed by AI. Fails with `unknown-place`.",
    inputSchema: {
      type: "object",
      properties: {
        place: {type: "string", minLength: 1, maxLength: 200},
        control: {type: "string", enum: ["button", "text", "meter", "picture"]},
        language: {type: "string", maxLength: 20},
      },
      required: ["place", "control"],
      additionalProperties: false,
    },
    annotations: {readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false},
  },
  {
    name: "edit_screen",
    title: "Edit a screen",
    description: "Changes a screen's layout with the Screens editor's operations: \"set\" {node, props} sets properties (null removes one), \"add\" {type, parent?: node id (default the screen), index?, props?} adds a node and returns its id (without `index`, a layer goes on top of the layers of its kind, under any dialog),\"remove\" {nodes: [ids]} removes nodes (locked ones stay), \"move\" {node, parent?, index?} moves a node in the tree. One undo step in Screens; the nodes are marked as changed by AI. Refused when `revision` is stale (`conflict`) or a node id is unknown (`unknown-node`).",
    inputSchema: {
      type: "object",
      properties: {
        screen: {type: "string", minLength: 1, maxLength: 200},
        revision,
        operations: {
          type: "array",
          minItems: 1,
          maxItems: 200,
          items: {
            type: "object",
            properties: {
              op: {type: "string", enum: ["set", "add", "remove", "move"]},
              node: {type: "string", maxLength: 200},
              nodes: {type: "array", maxItems: 500, items: {type: "string", maxLength: 200}},
              parent: {type: "string", maxLength: 200},
              index: {type: "integer", minimum: 0, maximum: 100_000},
              type: {type: "string", maxLength: 100},
              props: {type: "object"},
            },
            required: ["op"],
          },
        },
      },
      required: ["screen", "revision", "operations"],
      additionalProperties: false,
    },
    annotations: {readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false},
  },
  {
    name: "read_pack_data",
    title: "Read pack data",
    description: "Reads the data a pack keeps: \"tips\" (TIPS entries and character profiles), \"phone\" (phone contacts and groups; the conversations themselves are Story lines), \"map\" (places on a map; `file` is the project-relative .map.json, listed when left out), or any other extension's id whose manifest declares data files (`file` picks one when it has several; the answer includes the file's JSON Schema). Returns the document as JSON and its `revision`. Fails with `pack-not-installed`, or `no-data` when the file does not exist yet (with what it starts as, when the pack says).",
    inputSchema: {
      type: "object",
      properties: {
        pack: {type: "string", minLength: 1, maxLength: 200, description: "tips, phone, map, or an extension id such as \"quiz\" or \"acme/quiz\"."},
        file: {type: "string", maxLength: 400},
      },
      required: ["pack"],
      additionalProperties: false,
    },
    annotations: {readOnlyHint: true, idempotentHint: true, openWorldHint: false},
  },
  {
    name: "write_pack_data",
    title: "Write pack data",
    description: "Replaces a pack's data document (as read with read_pack_data, changed) after the Studio's own reader accepts it (for an extension's data file: it fits the file's schema); a document that does not is refused with `invalid` and the reasons. One undo step; marked as changed by AI. Refused when `revision` is stale (`conflict`).",
    inputSchema: {
      type: "object",
      properties: {
        pack: {type: "string", minLength: 1, maxLength: 200},
        file: {type: "string", maxLength: 400},
        revision,
        document: {type: "object"},
      },
      required: ["pack", "revision", "document"],
      additionalProperties: false,
    },
    annotations: {readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false},
  },
  {
    name: "update_project_settings",
    title: "Change project settings",
    description: "Changes project settings: `name` (the game's name), `defaultLocale`, `supportedLocales`, `resolution` ({width, height} in pixels) and any `settings.<key>` (the engine's settings, see get_project_structure with include [\"settings\"]). A value of null removes a settings key. One undo step in Project; marked as changed by AI. Other keys are refused with `not-allowed`.",
    inputSchema: {
      type: "object",
      properties: {
        changes: {
          type: "array",
          minItems: 1,
          maxItems: 50,
          items: {type: "object", properties: {key: {type: "string", minLength: 1, maxLength: 200}, value: {}}, required: ["key", "value"], additionalProperties: false},
        },
      },
      required: ["changes"],
      additionalProperties: false,
    },
    annotations: {readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false},
  },
  {
    name: "check_project",
    title: "Check for problems",
    description: "Checks the project the way the Studio's problem list does and returns each problem as: severity, what is wrong, what to do, details, and where (project-relative file and 1-based line). `scene`: check only that scene, as written now (fast). Without it the whole project is validated by the engine (saves first; up to a few minutes on a large project). Answers `untrusted` when the author has not allowed this project's code to run (scene checks still work).",
    inputSchema: {
      type: "object",
      properties: {scene, language},
      additionalProperties: false,
    },
    annotations: {readOnlyHint: true, idempotentHint: true, openWorldHint: false},
  },
  {
    name: "render_frame",
    title: "See a frame",
    description: "Renders what the game shows, with the engine, as a PNG image: at a Story line (`scene` and `line`: the stage, text box and choices as they are when the story reaches that line), or a screen (`screen`, with sample data). Saves the project first. `width` in pixels (default 960, up to 1920; the height follows the game's aspect). The first frame of a session builds a preview and can take up to a minute. Fails with `preview-unavailable` (with the reason) when the engine cannot draw.",
    inputSchema: {
      type: "object",
      properties: {
        scene: {...scene, description: `${scene.description} Use with \`line\`.`},
        line: line("The line to show"),
        screen: {type: "string", maxLength: 200, description: "A screen key, instead of scene and line."},
        width: {type: "integer", minimum: 160, maximum: 1920},
      },
      additionalProperties: false,
    },
    annotations: {readOnlyHint: true, idempotentHint: true, openWorldHint: false},
  },
  {
    name: "start_play",
    title: "Play from a line",
    description: "Starts the game in a window on the author's screen from a scene, at a 1-based `line` or a `label` (default: the scene's start), the way Play does. The author plays it; nothing comes back but whether it started. Saves first. Fails with `untrusted` when the author has not allowed this project's code to run.",
    inputSchema: {
      type: "object",
      properties: {
        scene,
        line: line("The line to start at"),
        label: {type: "string", maxLength: 200},
      },
      required: ["scene"],
      additionalProperties: false,
    },
    annotations: {readOnlyHint: true, destructiveHint: false, idempotentHint: false, openWorldHint: false},
  },
  {
    name: "walk_story",
    title: "Walk every branch",
    description: "Walks the story without playing it, trying every option of every choice (up to `maxPaths` routes, default 200), from the entry scene or from `scene`. Reports the endings reached (scene, line), labels and scenes no route reaches, dead ends (a route that runs off the end of a scene without a jump or [end], or into a missing scene or label) with the choices that lead there, and whether the walk was cut short. Static: conditions are followed as written, variables are not evaluated beyond what the Story sets.",
    inputSchema: {
      type: "object",
      properties: {
        scene: {...scene, description: `Where to start. Default: the game's entry scene. ${scene.description}`},
        maxPaths: {type: "integer", minimum: 1, maximum: 2000},
      },
      additionalProperties: false,
    },
    annotations: {readOnlyHint: true, idempotentHint: true, openWorldHint: false},
  },
  {
    name: "localization_status",
    title: "Translation status",
    description: "For each game language, as the engine counts it by line ID (prismatix l10n status): how many Story lines, choice options and UI strings are translated, outdated (the source changed since) or missing, per file. Needs the author to allow the project's code to run.",
    inputSchema: noArgs,
    annotations: {readOnlyHint: true, idempotentHint: true, openWorldHint: false},
  },
  {
    name: "voice_status",
    title: "Voice recording status",
    description: "For a voice set (the source language's, or `language`'s own, which falls back to the source set line by line), as the engine checks it (prismatix voice check): speaking lines and how many are recorded, what is missing per character, files that belong to no line, lines with two files, and recordings that are silent, clip, start or end with long silence or have another sample rate. Recordings are named by line ID. Needs the author to allow the project's code to run.",
    inputSchema: {type: "object", properties: {language: {type: "string", maxLength: 20, description: "A game language's own voice set; omit for the source language's."}}, additionalProperties: false},
    annotations: {readOnlyHint: true, idempotentHint: true, openWorldHint: false},
  },
  {
    name: "delete_file",
    title: "Delete a file (asks the author)",
    description: "Moves a project file (an asset, a scene file, a layout) to the project's trash, after the author agrees in the Studio; the author can undo it. `path` is project-relative. Answers `declined` when the author says no, `timeout` when nobody answers within two minutes, `bad-path` for a path outside the project or in a hidden or package folder.",
    inputSchema: {
      type: "object",
      properties: {path: {type: "string", minLength: 1, maxLength: 400}, reason: {type: "string", maxLength: 300, description: "One sentence the author sees: why."}},
      required: ["path"],
      additionalProperties: false,
    },
    annotations: {readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false},
    asks: true,
  },
  {
    name: "remove_pack",
    title: "Remove a pack (asks the author)",
    description: "Removes an installed pack (id from get_project_structure, for example \"prisx/tips\") after the author agrees in the Studio. Its commands stop working in the Story. Answers `declined`, `timeout` or `unknown-pack`.",
    inputSchema: {
      type: "object",
      properties: {id: {type: "string", minLength: 1, maxLength: 200}, reason: {type: "string", maxLength: 300}},
      required: ["id"],
      additionalProperties: false,
    },
    annotations: {readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false},
    asks: true,
  },
];

/** What every client reads first (the server's `instructions`). */
export const mcpInstructions = [
  "You are connected to PrismatiX Studio, the editor of a visual novel the author has open. Work alongside the author: they see your changes marked in the Studio and keep or revert them.",
  "Start with get_studio_context. Read before you edit: edit_story, edit_screen and write_pack_data need the revision you read, and a stale one is refused.",
  "Story files (.pxstory): indentation is never significant; the Studio writes it. Lines are 1-based. Each line has a save identity; edit through these tools, never by rewriting a file, so the identities survive.",
  "Write lines with structured items (say, narration, command, label, choice); use list_commands for command arguments and list_performances for [perform]. After editing, call check_project for the scene and fix what you introduced.",
  "Paths are project-relative. You cannot run commands or read outside the project. Deleting files and removing packs ask the author first.",
].join("\n");
