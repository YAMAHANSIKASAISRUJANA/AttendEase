
import React from "react";
import LearnerDashboard from "./learner/LearnerDashboard";
import Login from "./learner/Login";

function App() {
  const isLoggedIn = Boolean(sessionStorage.getItem("token"));
  const currentPath = window.location.pathname;

  if (currentPath === "/login" || !isLoggedIn) {
    return <Login />;
  }

  return <LearnerDashboard />;
}

export default App;
