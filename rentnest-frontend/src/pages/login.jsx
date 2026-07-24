import React, { useState } from 'react';
import axios from 'axios';
import { useNavigate } from 'react-router-dom';

function Login() {
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [error, setError] = useState('');
    
    // navigate hume login hone ke baad doosre page par bhejne ke kaam aayega
    const navigate = useNavigate();

    const handleLogin = async (e) => {
        e.preventDefault(); // Page refresh hone se rokne ke liye
        setError(''); // Purane errors clear karne ke liye

        try {
            const response = await axios.post('http://localhost:5000/api/auth/login', {
                email: email,
                password: password
            });

            if (response.data.success) {
                // Login successful! Server ne jo Token diya hai usko browser mein save karenge
                localStorage.setItem('token', response.data.token);
                localStorage.setItem('user', JSON.stringify(response.data.user));
                
                alert(`Welcome back, ${response.data.user.name}! 🚀`);
                navigate('/properties'); // Redirect to properties page
            }
        } catch (err) {
            // Agar email/password galat ho
            setError(err.response?.data?.message || "Something went wrong!");
        }
    };

    return (
        <div className="container mt-5">
            <div className="row justify-content-center">
                <div className="col-md-5">
                    <div className="card shadow-lg border-0 rounded-lg mt-5">
                        <div className="card-header bg-primary text-white text-center py-3">
                            <h3 className="fw-bold mb-0">Login to RentNest</h3>
                        </div>
                        <div className="card-body p-4">
                            
                            {/* Error aane par laal dabba dikhega */}
                            {error && <div className="alert alert-danger">{error}</div>}
                            
                            <form onSubmit={handleLogin}>
                                <div className="form-floating mb-3">
                                    <input 
                                        type="email" 
                                        className="form-control" 
                                        id="email" 
                                        placeholder="name@example.com"
                                        value={email}
                                        onChange={(e) => setEmail(e.target.value)}
                                        required 
                                    />
                                    <label htmlFor="email">Email address</label>
                                </div>
                                <div className="form-floating mb-4">
                                    <input 
                                        type="password" 
                                        className="form-control" 
                                        id="password" 
                                        placeholder="Password"
                                        value={password}
                                        onChange={(e) => setPassword(e.target.value)}
                                        required 
                                    />
                                    <label htmlFor="password">Password</label>
                                </div>
                                <button className="btn btn-primary w-100 py-2 fw-bold" type="submit">
                                    Login
                                </button>
                            </form>
                            
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}

export default Login;