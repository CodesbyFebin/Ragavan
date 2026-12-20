// Managed Node.js launchers may import this file instead of making it argv[1].
// Start explicitly on import; the index module remains side-effect-free for tests.
import {startServer} from "./index.js";
startServer();
