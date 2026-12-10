# CompileCraft

**A Multi-Language Educational Compiler Pipeline (C, C++, Java) with a Custom TAC Virtual Machine and Electron Desktop IDE**

CompileCraft is a Compiler Construction Lab project implemented in C, Flex, and Bison. It compiles bounded educational subsets of **C**, **C++**, and **Java** through dedicated lexical and syntactic front ends into a shared Abstract Syntax Tree (AST), scoped Symbol Table, six-rule Semantic Analyzer, Three-Address Code (TAC) generator, and custom interactive TAC Virtual Machine—without delegating compilation or execution to `gcc`, `g++`, or `javac`.

An accompanying desktop IDE built with Electron, React, TypeScript, and Monaco Editor wraps the native `compilecraft` CLI to display each compilation stage (Tokens, AST, Symbol Table, TAC, and Diagnostics) alongside interactive standard input and output.

![CompileCraft Dark Theme IDE Overview](assets/screenshots/01-ide-overview-dark.png)

---

## Table of Contents

- [Screenshots](#screenshots)
- [Key Features](#key-features)
- [Supported Languages](#supported-languages)
- [System Architecture](#system-architecture)
- [Compiler Pipeline](#compiler-pipeline)
- [Technology Stack](#technology-stack)
- [Installation and Setup](#installation-and-setup)
- [Running CompileCraft](#running-compilecraft)
- [Testing](#testing)
- [Project Structure](#project-structure)
- [Known Limitations](#known-limitations)
- [Author and License](#author-and-license)
- [Future Development](#future-development)

---

## Screenshots

### IDE Overview & Themes

| Dark Theme Overview | Refined Light Theme Overview |
|---|---|
| ![CompileCraft Dark Theme](assets/screenshots/01-ide-overview-dark.png)<br>*Full desktop IDE layout in Dark Theme showing Explorer, Monaco editor, TAC panel, and Program Output.* | ![CompileCraft Light Theme](assets/screenshots/02-ide-overview-light.png)<br>*Refined Light Theme with matching Monaco syntax highlighting and panel contrast.* |

### Multi-Language Pipelines (C, C++, Java) & Interactive Execution

| C Compiler (`stdio.h`, `stdlib.h`, `stdbool.h`, `scanf`/`printf`) | C++ Compiler (`bits/stdc++.h`, `cin`/`cout`, Loops) |
|---|---|
| ![C Compiler Execution](assets/screenshots/03-c-compiler.png)<br>*C program using standard headers, `scanf`, `printf`, loop control flow, and live Symbol Table inspection.* | ![C++ Compiler Execution](assets/screenshots/04-cpp-compiler.png)<br>*C++ program with `#include <bits/stdc++.h>`, `using namespace std;`, `cin`, `for` loop, and TAC output.* |

| Java Compiler (`java.util.Scanner`, `java.io.*`) | Interactive Console (`stdin` / `stdout`) |
|---|---|
| ![Java Compiler Execution](assets/screenshots/05-java-compiler.png)<br>*Java program using `Scanner` (`nextLine` and `nextInt`), string concatenation, and AST view.* | ![Interactive Console Execution](assets/screenshots/06-interactive-console.png)<br>*Interactive execution with chained `cin >> a >> b;` streaming stdin and stdout through the TAC VM.* |

### Compiler Stage Analysis (Tokens, AST, Symbol Table, TAC & Diagnostics)

| Lexical Analysis — Tokens Panel | Syntax & Structural Analysis — AST Panel |
|---|---|
| ![Tokens Panel Analysis](assets/screenshots/11-tokens-analysis.png)<br>*Compiler-generated Flex token stream including `PP_INCLUDE`, keywords, identifiers, operators, and literals.* | ![AST Structure Panel](assets/screenshots/12-ast-structure.png)<br>*Shared AST built during Bison parsing showing declarations, blocks, loop lowering, conditionals, and expressions.* |

| Diagnostics & Error Navigation | Workspace & Folder Management |
|---|---|
| ![Diagnostics and Error Navigation](assets/screenshots/07-diagnostics.png)<br>*Semantic error diagnostics in the Errors and Problems panels with clickable line highlighting in the editor.* | ![Workspace Management](assets/screenshots/08-workspace-management.png)<br>*File Explorer hierarchy with nested folders, multiple open tabs, and per-language compilation.* |

| Editor & Theme Settings | Reopened Saved Disk Workspace |
|---|---|
| ![Theme and Editor Settings](assets/screenshots/09-theme-settings.png)<br>*Persistent editor settings popover for Light/Dark theme, font size, tab width, word wrap, and minimap.* | ![Reopened Saved Workspace](assets/screenshots/10-workspace-saving.png)<br>*Saved disk workspace automatically restored across Electron restarts with preserved folders and open tabs.* |

#### Symbol Table & Three-Address Code (TAC)

![Symbol Table and Three-Address Code Panels](assets/screenshots/13-symbol-table-and-tac.png)
*Scoped Symbol Table (top: global scope `0` and loop scope `1`) and generated Three-Address Code (bottom: labels `L1`–`L5`, temporaries `t1`–`t5`, and `printf` argument lowering) for the same compiled C program.*

---

## Key Features

### Compiler Features
- **Lexical Analysis (Flex):** Dedicated Flex specifications for C, C++, Java, and the baseline `.mc` language emit typed tokens with line/column tracking (`YYLTYPE`), escape validation, and `#include` directive tokenization (`PP_INCLUDE`).
- **Syntax Analysis (Bison):** Conflict-free LALR(1) grammars (`-Werror=conflicts-sr -Werror=conflicts-rr`) enforce valid grammar structure, header/import placement, and error recovery.
- **AST Construction:** Bison semantic actions construct a unified, memory-managed `AstNode` tree directly during parsing.
- **Scoped Symbol Table:** Hash-table scope stack tracking variable names, types, scope depth, declaration lines, array capacities, and exited scopes for Rule 3 scope-violation reporting.
- **Semantic Analysis:** Shared six-rule AST pass checking undeclared identifiers, same-scope redeclarations, exited-scope references, type mismatches, narrowing assignments, and invalid expressions/I/O signatures.
- **Error Diagnostics:** Stage-attributed (`Lexical`, `Syntax`, `Semantic`, `Runtime`) messages with line numbers that block downstream stages on compile failure.
- **Three-Address Code (TAC):** Linearized IR generation (`t1, t2, ...`, `L1, L2, ...`) covering arithmetic, relational/logical expressions, control flow, formatted output, and interactive input opcodes.
- **Custom TAC Virtual Machine:** Built-in C runtime executing in-memory `TacList` instructions with typed `int`/`float`/`bool`/`string` values, divide/modulo-by-zero checks, uninitialized-variable traps, and a `1,000,000`-step execution cap.

### Language Support
- **C Front End (`C_Compiler/`):** Procedural C subset with `#include <stdio.h>`, `<stdlib.h>`, `<string.h>`, `<math.h>`, `<stdbool.h>`, `printf(...)`, and `scanf(...)`.
- **C++ Front End (`CPP_Compiler/`):** Procedural C++ subset with `#include <iostream>`, `<string>`, `<vector>`, `<algorithm>`, `<cmath>`, `<bits/stdc++.h>`, `using namespace std;`, `cout`/`endl`, and chained `cin`.
- **Java Front End (`Java_Compiler/`):** Single-class Java subset with `import java.util.Scanner;`, `java.util.*`, `java.io.*`, `java.lang.*`, `System.out.print`/`println`, `+` string concatenation, and `Scanner` input methods.
- **Controlled Validation:** Malformed `#include` lines fail lexically; unsupported headers (e.g. `<pthread.h>`, `<thread>`) and unsupported imports (e.g. `import java.net.Socket;`) fail with explicit syntax diagnostics.

### Desktop IDE Features
- **Electron + React + TypeScript Host:** Desktop application powered by Monaco Editor with syntax highlighting and per-tab view-state preservation.
- **Compiler Inspector Panels:** Live **Tokens**, **AST**, **Symbol Table**, **TAC**, and **Errors** views backed directly by `bin/compilecraft.exe`.
- **Interactive Console:** Streaming `stdin`/`stdout`/`stderr` console supporting Enter-to-submit input, **Send EOF**, and **Stop** process termination, alongside workspace-wide **Problems** navigation and a read-only CLI invocation **Terminal** trace.
- **Workspace & File Management:** Blank-workspace Welcome Screen (`New File`, `Open File`, `Open Folder`), File menu (`Save`, `Save As`, `Save Workspace As`, `Close Folder`, `New Window`), folder creation, inline file rename with Windows naming validation, copy/cut/paste/delete, and persistent disk workspaces.
- **Themes, Layout & Shortcuts:** Persistent Dark and refined Light themes, keyboard-accessible resizable Explorer/Analysis/Bottom panels, clickable diagnostic line highlighting, and `Ctrl+Enter` unsaved-buffer execution.

---

## Supported Languages

CompileCraft implements **bounded educational language subsets** rather than complete ISO C, ISO C++, or standard Java implementations.

| Aspect | C (`C_Compiler/`) | C++ (`CPP_Compiler/`) | Java (`Java_Compiler/`) |
|---|---|---|---|
| **Lexer & Parser** | Flex (`lexer.l`) + Bison LALR(1) (`parser.y`) | Flex (`lexer.l`) + Bison LALR(1) (`parser.y`) | Flex (`lexer.l`) + Bison LALR(1) (`parser.y`) |
| **Entry Point** | `int main()` / `int main(void)` | Optional `using namespace std;`, `int main()` / `int main(void)` | `[public] class Name { public static void main(String[] args) }` |
| **Supported Constructs** | `int`, `float`, `_Bool`/`bool`, fixed `char buf[N]`; blocks, `if`/`else if`/`else`, `while`, `for`, `++`/`--`, arithmetic/relational/logical ops | `int`, `float`, `bool`, `string`/`std::string`; blocks, `if`/`else if`/`else`, `while`, `for`, `++`/`--`, arithmetic/relational/logical ops | `int`, `float`, `boolean`, `String`, `Scanner`; blocks, `if`/`else if`/`else`, `while`, `for`, `++`/`--`, string `+` concatenation |
| **Headers & Imports (M19)** | `#include <stdio.h>`, `<stdlib.h>`, `<string.h>`, `<math.h>`, `<stdbool.h>` (tokenized as `PP_INCLUDE`, validated before `main`) | `#include <iostream>`, `<string>`, `<vector>`, `<algorithm>`, `<cmath>`, `<bits/stdc++.h>` (tokenized as `PP_INCLUDE`, validated before `main`) | `import java.util.Scanner;`, `java.util.*`, `java.io.*`, `java.lang.*`, `java.lang.System`, `java.lang.String` (validated before `class`) |
| **Input / Output** | `printf` (`%d`, `%f`, `%.Nf`, `%s`, `%%`), `scanf` (`%d`, `%f`, `%s`, `%Ns`, `%%`, `&var`) | `cout`/`std::cout << ...`, `endl`/`std::endl`, single and chained `cin`/`std::cin >> ...` | `System.out.print`, `System.out.println`, `new Scanner(System.in)` (`nextInt`, `nextFloat`, `nextBoolean`, `next`, `nextLine`) |
| **Known Limitations** | No user functions, structs, general arrays/pointers, `switch`, `break`/`continue`, `#define`, or unimplemented `<stdlib.h>`/`<math.h>`/`<string.h>` library calls | No user classes/methods, templates, STL container types (`std::vector`, `std::sort`, etc.), references, `std::getline`, `boolalpha`, or `#define` | Single entry class/`main` only; no user methods/fields/inheritance, generics, arrays beyond `String[] args`, `try-catch`, or unimplemented `java.io`/`java.util` classes |

---

## System Architecture

CompileCraft separates its **C-based compiler and TAC VM** from the **Electron/React desktop IDE**. Node.js and Electron do not perform compilation or execution logic; they act solely as a hardened desktop shell that invokes the native compiled C binaries.

![CompileCraft System Architecture](assets/diagram.png)
*System architecture diagram showing the Desktop IDE UI, Electron Host IPC boundary, Language Front Ends, Shared Compiler Middle End, and TAC Virtual Machine (`assets/diagram.png`).*

### Architectural Layers

1. **Desktop IDE UI (`frontend/src/`):** React + TypeScript application (`App.tsx`, `Workspace.tsx`, `EditorPane.tsx`, `FileExplorer.tsx`, `ResultsPanel.tsx`, `BottomPanel.tsx`, `WelcomeScreen.tsx`) managing Monaco editor buffers, panel layout persistence, and workspace state (`useWorkspace.ts`).
2. **Electron Integration (`frontend/electron/`):** `preload.cjs` exposes a restricted `window.compilecraft` API via `contextBridge` (`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`). `main.cjs` validates requests, writes active editor buffers to temporary files, and spawns `bin/compilecraft.exe` directly (`shell: false`), streaming live program I/O over `compilecraft:exec-event`. `workspaceManager.cjs` handles validated disk workspace operations.
3. **Language Front Ends (`C_Compiler/`, `CPP_Compiler/`, `Java_Compiler/`):** Independent Flex lexers and Bison parsers convert `.c`, `.cpp`, and `.java` sources into the same AST representation. Each front end builds a lexer binary (`compilecraft-lexer-{c,cpp,java}.exe`) and a full compiler driver (`compilecraft-{c,cpp,java}.exe`). Separate baseline `.mc` drivers (`src/lexer/`, `src/parser/`, `src/semantic/`, `src/tac/`) are retained for milestone regression suites.
4. **Shared Compiler Middle End (`src/ast/`, `src/symbol_table/`, `src/semantic/`, `src/tac/`):** One unified C implementation handles AST node ownership (`ast.c`), scoped symbol lookup (`symbol_table.c`), six-rule semantic validation (`semantic.c`), and TAC lowering (`tac.c`) across all three languages.
5. **TAC Execution Engine (`src/vm/`):** `vm.c` and `vm_value.c` execute the in-memory `TacList` produced by `tac_generate_program()` when invoked with `--run`.

> **Note on runtime routing vs. diagram overview:** In the implementation, `src/main.c` (`bin/compilecraft.exe`) acts as the top-level CLI dispatcher that routes `.c`, `.cpp`, and `.java` inputs by extension to the corresponding `compilecraft-{c,cpp,java}.exe` or `compilecraft-lexer-{c,cpp,java}.exe` sibling executable; each front end's `main_compiler.c` then drives parsing, semantic analysis, TAC generation, and `vm_execute()` directly in memory.

---

## Compiler Pipeline

```text
Source Code → Lexical Analysis → Syntax Analysis → AST → Semantic Analysis → TAC Generation → TAC Virtual Machine → Program Output
```

1. **Lexical Analysis (Flex):** Scans raw source characters into typed tokens (including `PP_INCLUDE` for C/C++ `#include <...>` directives), strips comments and whitespace, tracks line/column coordinates, and rejects unrecognized characters, invalid escapes, or malformed `#include` lines.
2. **Syntax Analysis (Bison):** Consumes tokens from Flex (`yylex()`), enforces language grammar rules and header/import placement, and reports syntax errors with recovery while gating downstream stages on failure.
3. **Abstract Syntax Tree (AST):** Constructed directly inside Bison grammar actions (no separate full Parse Tree is stored or displayed). Language-specific syntax such as `for` loops, `printf`, `cout`, and `System.out.println` is normalized into shared `AstNode` structures passed to the middle end.
4. **Semantic Analysis & Symbol Table:** Traverses the AST using the scoped Symbol Table to verify declarations, block/loop scope visibility, type compatibility, narrowing assignments, and I/O format/target contracts before freeing or rejecting invalid programs.
5. **TAC Generation:** Walks the semantically verified AST to emit linear Three-Address Code (`TacList`) with temporary registers (`t1, t2, ...`), control-flow labels (`L1, L2, ...`), and typed I/O instructions; the AST is freed immediately afterward.
6. **TAC Virtual Machine:** Executes the in-memory `TacList` instruction by instruction under `--run`, maintaining variable storage, evaluating expressions/jumps, servicing interactive `stdin`/`stdout`, trapping runtime faults, and halting infinite loops at `1,000,000` steps.

---

## Technology Stack

### Compiler & Virtual Machine
- **Implementation Language:** C (C11, compiled with `-Wall -Wextra -pedantic -std=c11`)
- **Compiler Generators:** Flex (lexical analysis), GNU Bison (LALR(1) parsing)
- **Toolchain & Build:** GCC (MSYS2 UCRT64), GNU Make (`mingw32-make`)
- **Supported Educational Target Frontends:** C, C++, and Java subsets (plus baseline `.mc`)

### Desktop IDE & Test Tooling
- **Frontend UI:** React, TypeScript, Monaco Editor (`@monaco-editor/react`, `monaco-editor`), Vite, Tailwind CSS, `lucide-react`
- **Desktop Host & IPC:** Electron, Node.js (`contextBridge`, `ipcMain`, `child_process.spawn`, `fs.promises`)
- **Quality & Automated Testing:** Python 3 (`tests/run_tests.py`, `tests/cli/test_cli.py`, `tests/vm/test_vm_execution.py`), `oxlint`, Node.js CDP Electron E2E test suites

---

## Installation and Setup

### Prerequisites (Windows)
1. **64-bit MSYS2 UCRT64 toolchain** (default path `E:/msys64` in [Makefile](Makefile); override via `MSYS2_ROOT=<path>` if installed elsewhere):
   - `gcc` (C11)
   - `flex`
   - `bison`
   - `mingw32-make` (GNU Make)
2. **Python 3** available on `PATH` (for compiler, VM, and CLI test runners).
3. **Node.js and npm** (for building and launching the Electron IDE).

### Build the Compiler & VM Binaries

```powershell
mingw32-make toolchain-check
mingw32-make all
```

If MSYS2 is installed at a different location (for example `C:/msys64`), pass `MSYS2_ROOT`:

```powershell
mingw32-make MSYS2_ROOT=C:/msys64 all
```

### Install Frontend Dependencies & Build the IDE

```powershell
npm --prefix frontend install
npm --prefix frontend run build
```

---

## Running CompileCraft

### Desktop IDE

Launch the Electron application using the repository batch launcher or npm script:

```powershell
.\run_ide.bat
```

Or via npm:

```powershell
npm --prefix frontend run electron:start
```

Basic IDE workflow:
1. From the Welcome Screen (or **File** menu), click **New File...**, **Open File...**, or **Open Folder...**.
2. Select **C**, **C++**, or **Java** in the top language selector and edit your code in Monaco.
3. Save individual files with `Ctrl+S` or export the full project via **Save Workspace As...**.
4. Click **Run** or press `Ctrl+Enter` to compile and execute the latest editor contents (including unsaved edits).
5. Enter interactive input directly in the **Program Output** console (press `Enter` to send a line, **Send EOF** to close stdin, or **Stop** to terminate).
6. Switch between **Tokens**, **AST**, **Symbol Table**, **TAC**, and **Errors** in the right-hand analysis panel, or click any diagnostic in **Errors** / **Problems** to jump straight to that line.

### Unified Command-Line Compiler (`bin\compilecraft.exe`)

```powershell
# Compile and execute on the custom TAC Virtual Machine
.\bin\compilecraft.exe --run tests\c\tac\15_std_headers.c
.\bin\compilecraft.exe --run tests\cpp\tac\19_bits_stdcpp_headers.cpp
.\bin\compilecraft.exe --run tests\java\tac\19_multiple_imports.java

# Inspect individual compilation stages
.\bin\compilecraft.exe --tokens tests\c\tac\15_std_headers.c
.\bin\compilecraft.exe --ast tests\cpp\tac\19_bits_stdcpp_headers.cpp
.\bin\compilecraft.exe --symtab tests\java\tac\19_multiple_imports.java

# Emit Three-Address Code (default mode)
.\bin\compilecraft.exe tests\cpp\tac\19_bits_stdcpp_headers.cpp
```

Baseline `.mc` fixtures use their standalone drivers (`bin\compilecraft-lexer.exe`, `bin\compilecraft-parser.exe`, `bin\compilecraft-semantic.exe`, `bin\compilecraft-tac.exe`).

---

## Testing

### Compiler, VM & Unified CLI Suites

```powershell
# Full clean build + all C unit tests and automated regression suites
mingw32-make clean all test

# Run test suites without cleaning
mingw32-make test
```

Latest verified M19 results (`mingw32-make clean all test`):
- **Build cleanliness:** Zero GCC warnings (`-Wall -Wextra -pedantic -std=c11`), zero Bison conflicts (`-Werror=conflicts-sr -Werror=conflicts-rr`).
- **C Unit Executables:** **4 / 4 passed** (`test-ast-list-ownership`, `test-symbol-table`, `test-tac`, `test-vm`).
- **Automated Regression & CLI Suites:** **550 / 550 cases passed** across 21 suites:
  - Baseline `.mc`: Lexer (`18/18`), Parser (`34/34`), Expr AST (`30/30`), Program AST (`25/25`), AST Ownership (`14/14`), Semantic (`26/26`), TAC Golden (`16/16`).
  - C Front End: Lexer (`28/28`), Parser (`27/27`), Semantic (`27/27`), TAC (`15/15`).
  - C++ Front End: Lexer (`25/25`), Parser (`36/36`), Semantic (`14/14`), TAC (`20/20`).
  - Java Front End: Lexer (`20/20`), Parser (`38/38`), Semantic (`18/18`), TAC (`19/19`).
  - Shared TAC VM Execution (`tests/vm/test_vm_execution.py`): **44 / 44** passed.
  - Unified CLI (`tests/cli/test_cli.py`): **56 / 56** passed.

### Frontend Build, Lint & Electron E2E Suites

```powershell
npm --prefix frontend run build
npm --prefix frontend run lint

node frontend/tests/e2e_interactive_console.mjs
node frontend/tests/e2e_file_rename.mjs
node frontend/tests/e2e_ux_refinements.mjs
node frontend/tests/e2e_workspace_management.mjs
node frontend/tests/e2e_file_context_menu.mjs
node frontend/tests/e2e_file_menu.mjs
node frontend/tests/e2e_welcome_screen.mjs
```

Latest verified M19 frontend results:
- **Frontend Build (`tsc -b && vite build`):** Passed (`0` errors).
- **Frontend Lint (`oxlint src`):** Passed (`0` warnings, `0` errors across 36 files).
- **Electron E2E Suites (56 / 56 passed across 7 suites):**
  - `e2e_interactive_console.mjs`: **16 / 16** passed
  - `e2e_file_rename.mjs`: **9 / 9** passed
  - `e2e_ux_refinements.mjs`: **4 / 4** passed
  - `e2e_workspace_management.mjs`: **5 / 5** passed
  - `e2e_file_context_menu.mjs`: **7 / 7** passed
  - `e2e_file_menu.mjs`: **9 / 9** passed
  - `e2e_welcome_screen.mjs`: **6 / 6** passed

---

## Project Structure

```text
CompileCraft/
├── Makefile                     # Toolchain checks, compiler/VM builds, and 21+ test targets
├── README.md                    # Project documentation and visual showcase
├── run_ide.bat                  # Windows launcher for the Electron desktop IDE
├── assets/
│   ├── diagram.png              # System architecture diagram
│   └── screenshots/             # 13 genuine M19 Electron IDE captures
├── C_Compiler/                  # C-subset Flex lexer, Bison parser, tokens, and CLI driver
├── CPP_Compiler/                # C++-subset Flex lexer, Bison parser, tokens, and CLI driver
├── Java_Compiler/               # Java-subset Flex lexer, Bison parser, tokens, and CLI driver
├── src/
│   ├── main.c                   # Unified multi-language CLI dispatcher (bin/compilecraft.exe)
│   ├── lexer/                   # Baseline .mc lexer
│   ├── parser/                  # Baseline .mc parser
│   ├── ast/                     # Shared AST representation and ownership helpers
│   ├── symbol_table/            # Shared scoped Symbol Table
│   ├── semantic/                # Shared six-rule Semantic Analyzer
│   ├── tac/                     # Shared Three-Address Code (TAC) generator
│   └── vm/                      # Shared TAC Virtual Machine and tagged value runtime
├── frontend/
│   ├── electron/                # Main process, preload IPC bridge, and disk workspace manager
│   ├── public/                  # Desktop application icon assets
│   ├── src/                     # React/TypeScript IDE shell, Monaco editor, panels, services
│   └── tests/                   # 7 Electron CDP end-to-end test suites
├── tests/                       # C unit tests, Python regression runners, CLI/VM/language suites
└── docs/                        # Technical specs (grammar, tokens, AST, TAC, VM, frontends)
```

---

## Known Limitations

- **Bounded Educational Subsets:** None of the three front ends implement full ISO C, ISO C++, or standard Java specifications (see [docs/c_frontend.md](docs/c_frontend.md), [docs/cpp_frontend.md](docs/cpp_frontend.md), and [docs/java_frontend.md](docs/java_frontend.md)).
- **Header & Import Recognition vs. Library Coverage:** Recognizing headers such as `<stdlib.h>`, `<string.h>`, `<math.h>`, `<vector>`, `<algorithm>`, `<cmath>`, `<bits/stdc++.h>`, or `import java.io.*;` validates and permits standard source headers without implementing every STL container, math function, or Java library class. Calls to unimplemented library APIs are rejected with compile-time diagnostics.
- **No Arbitrary Preprocessing or Macros:** `#define`, `#ifdef`, `#pragma`, and quoted local includes (`#include "..."`) are intentionally rejected; no external preprocessor or filesystem header loading is performed.
- **Logical Operator Evaluation (`DEC-07`):** `&&` and `||` currently emit eager TAC evaluation rather than short-circuit control-flow jumps.
- **Unified Simplified Scoping:** Variable initializers evaluate before inserting the newly declared variable into the current scope, and Java block shadowing is allowed uniformly under the shared Symbol Table.
- **VM-Only Execution & Step Limit:** Programs run on CompileCraft's TAC Virtual Machine (capped at `1,000,000` steps to prevent infinite loops) rather than emitting native x86/ARM machine code or JVM bytecode.
- **IDE Diagnostic Columns & Terminal Tab:** Compiler error output reports source line numbers without column numbers, and the bottom **Terminal** tab is a read-only CLI invocation log rather than an interactive system shell.
- **Desktop Packaging:** The IDE runs locally via Electron (`run_ide.bat` / `npm --prefix frontend run electron:start`); a standalone Windows installer is not yet packaged.

---

## Author and License

- **Repository**: [ak1bhasan/CompileCraft](https://github.com/ak1bhasan/CompileCraft)
- **License**: No explicit license file is currently present in the repository.

---

## Future Development

Potential optional extensions for future work include:
- Packaging a standalone Windows desktop installer bundling `bin/compilecraft.exe` and Electron assets.
- Upgrading `&&` and `||` TAC lowering from eager evaluation to short-circuit branching (`DEC-07`).
- Extending the shared IR and front ends with user-defined functions, general arrays, `switch`, `break`/`continue`, and additional standard library functions.
- Consolidating IDE analysis/execution CLI invocations to reduce redundant compilation passes per run.
