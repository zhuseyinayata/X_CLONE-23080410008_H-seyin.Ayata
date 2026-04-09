import { Routes, Route } from "react-router-dom";
import Home from "./pages/Home";
import Profile from "./pages/Profile";
import Explore from "./pages/Explore";
import Hashtag from "./pages/Hashtag";
import Login from "./pages/Login";
import Register from "./pages/Register";
import VerifyEmail from "./pages/VerifyEmail";
import Bookmarks from "./pages/Bookmarks";
import Archive from "./pages/Archive";
import Settings from "./pages/Settings";
import Notifications from "./pages/Notifications";
import Messages from "./pages/Messages";
import Search from "./pages/Search";
import Layout from "./components/Layout";

function Stub({ title }: { title: string }) {
  return <Layout title={title}><div className="empty">{title} — çok yakında.</div></Layout>;
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Home />} />
      <Route path="/u/:username" element={<Profile />} />
      <Route path="/explore" element={<Explore />} />
      <Route path="/hashtag/:tag" element={<Hashtag />} />
      <Route path="/notifications" element={<Notifications />} />
      <Route path="/messages" element={<Messages />} />
      <Route path="/messages/:peerId" element={<Messages />} />
      <Route path="/search" element={<Search />} />
      <Route path="/bookmarks" element={<Bookmarks />} />
      <Route path="/archive" element={<Archive />} />
      <Route path="/settings" element={<Settings />} />
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />
      <Route path="/verify-email" element={<VerifyEmail />} />
    </Routes>
  );
}
