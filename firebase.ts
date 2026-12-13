import { initializeApp } from "firebase/app";
import { getAuth } from "firebase/auth";

// This is the existing Firebase project configuration from the supplied app.
// The Firebase Web API key is public configuration, not a server secret.
const firebaseConfig = {
  apiKey: "AIzaSyCnpzvuVKAaF33-r9MlLAw8n4uvPS46iQQ",
  authDomain: "new-vedant.firebaseapp.com",
  projectId: "new-vedant",
  storageBucket: "new-vedant.firebasestorage.app",
  messagingSenderId: "555105297155",
  appId: "1:555105297155:web:98baa03fd1a66f769d7f36",
  measurementId: "G-615HCC57TK",
};

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export default app;
