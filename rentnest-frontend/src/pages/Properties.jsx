import React, { useState, useEffect } from 'react';
import axios from 'axios';

function Properties() {
    // State variables: Ek data store karne ke liye, dusra loading spinner ke liye
    const [properties, setProperties] = useState([]);
    const [loading, setLoading] = useState(true);

    // useEffect tab chalta hai jab page load hota hai
    useEffect(() => {
        // Node.js Backend (Port 5000) ko request bhej rahe hain
        axios.get('http://localhost:5000/api/properties')
            .then((response) => {
                setProperties(response.data.data); // Backend se aaya data state mein daala
                setLoading(false);
            })
            .catch((error) => {
                console.error("Error fetching data: ", error);
                setLoading(false);
            });
    }, []);

    // Agar data aane mein time lag raha hai, toh Loading dikhayenge
    if (loading) {
        return <div className="spinner-border text-primary mt-5" role="status"><span className="visually-hidden">Loading...</span></div>;
    }

    return (
        <div className="container mt-4 text-start">
            <h2 className="mb-4 text-primary fw-bold">Available Properties</h2>
            
            <div className="row">
                {properties.length === 0 ? (
                    <div className="alert alert-warning">No properties found. Be the first to add one!</div>
                ) : (
                    // Array.map() use karke har property ke liye ek Card bana rahe hain
                    properties.map((property) => (
                        <div className="col-md-4 mb-4" key={property.id}>
                            <div className="card shadow-sm h-100 border-0">
                                {/* Dummy image laga rahe hain jab tak original na ho */}
                                <img 
                                    src={`https://via.placeholder.com/400x250?text=${property.title.replace(' ', '+')}`} 
                                    className="card-img-top rounded-top" 
                                    alt="Property" 
                                />
                                <div className="card-body">
                                    <h5 className="card-title fw-bold">{property.title}</h5>
                                    <p className="card-text text-muted mb-2">📍 {property.location}</p>
                                    <p className="card-text text-truncate">{property.description}</p>
                                    <h5 className="text-success fw-bold">₹{property.rent} <span className="fs-6 text-muted fw-normal">/ month</span></h5>
                                </div>
                                <div className="card-footer bg-white border-0 pb-3 pt-0">
                                    <button className="btn btn-outline-primary w-100">Contact Owner</button>
                                </div>
                            </div>
                        </div>
                    ))
                )}
            </div>
        </div>
    );
}

export default Properties;