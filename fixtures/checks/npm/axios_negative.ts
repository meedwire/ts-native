// What native-axios refuses at compile time: an option that would do nothing, and a use of `data` without its type.
import axios from "@meedwire/native-axios";
interface User { id: number }
void axios.get("/", { maxRedirects: 5 });
void axios.get("/", { cancelToken: null });
void axios.get("/", { onUploadProgress: () => {} });
void axios.get("/", { proxy: false });
void axios.get("/", { adapter: "xhr" });
axios.interceptors.response.use((response) => response.data);
void axios.get("/").then((r) => r.data.id);
