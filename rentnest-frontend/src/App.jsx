import { BrowserRouter as Router, Routes, Route, Link } from 'react-router-dom';
import Properties from './pages/Properties';
import Login from './pages/Login'; // <-- Login page import kar liya

function App() {
  return (
    <Router>
      {/* Humara Bootstrap Navbar */}
      <nav className="navbar navbar-expand-lg navbar-dark bg-primary shadow-sm">
        <div className="container">
          <Link className="navbar-brand fw-bold" to="/">🏠 RentNest</Link>
          <div className="collapse navbar-collapse">
            <ul className="navbar-nav ms-auto">
              <li className="nav-item">
                <Link className="nav-link" to="/">Home</Link>
              </li>
              <li className="nav-item">
                <Link className="nav-link" to="/properties">Properties</Link>
              </li>
              <li className="nav-item">
                <Link className="btn btn-light ms-2" to="/login">Login</Link>
              </li>
            </ul>
          </div>
        </div>
      </nav>

      {/* Pages jo change honge */}
      <div className="container mt-5 text-center">
        <Routes>
          {/* Home Route */}
          <Route path="/" element={
            <div>
              <h1 className="display-4 fw-bold text-primary">Welcome to RentNest!</h1>
              <p className="lead">Your modern property rental platform.</p>
            </div>
          } />
          
          {/* Properties Route */}
          <Route path="/properties" element={<Properties />} />
          
          {/* Login Route (Ab yeh Coming Soon nahi raha!) */}
          <Route path="/login" element={<Login />} />
        </Routes>
      </div>
    </Router>
  );
}

export default App;