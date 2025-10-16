import { useState, useRef, useEffect } from 'react';
import './ChatBot.css';

function ChatBot() {
  const [messages, setMessages] = useState([
    {
      id: 1,
      text: "Hi! I'm Bella Italia's booking assistant. I can help you make a reservation or answer questions about our restaurant. What would you like to know?",
      sender: "bot"
    }
  ]);
  const [inputText, setInputText] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [bookingData, setBookingData] = useState(null);
  const [isBooking, setIsBooking] = useState(false);
  
  const messagesEndRef = useRef(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages, bookingData]);

  const handleSendMessage = async () => {
    if (inputText.trim() === '') return;

    const userMessage = {
      id: Date.now(),
      text: inputText,
      sender: 'user'
    };
    
    setMessages(prev => [...prev, userMessage]);
    setInputText('');
    setIsLoading(true);

    try {
      const response = await fetch('https://restaurant-chatbot-backend-apql.onrender.com/api/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ 
          message: inputText,
          conversationHistory: messages
        })
      });

      const data = await response.json();
      let botText = data.response || "Sorry, I couldn't process that. Please try again.";
      
      // Check if the response contains booking data
      if (botText.includes('BOOKING_READY:')) {
        const parts = botText.split('BOOKING_READY:');
        const displayText = parts[0].trim();
        const jsonStr = parts[1].trim();
        
        try {
          const bookingInfo = JSON.parse(jsonStr);
          setBookingData(bookingInfo);
          botText = displayText;
        } catch (e) {
          console.error('Failed to parse booking data:', e);
        }
      }

      const botMessage = {
        id: Date.now() + 1,
        text: botText,
        sender: 'bot'
      };

      setMessages(prev => [...prev, botMessage]);
    } catch (error) {
      console.error('Error:', error);
      
      const errorMessage = {
        id: Date.now() + 1,
        text: "Sorry, I'm having trouble connecting. Please check your internet connection and try again.",
        sender: 'bot'
      };
      setMessages(prev => [...prev, errorMessage]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleConfirmBooking = async () => {
    if (!bookingData) return;
    
    setIsBooking(true);

    try {
      const response = await fetch('https://restaurant-chatbot-backend-apql.onrender.com/api/create-booking', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          customerName: bookingData.name,
          customerEmail: bookingData.email || null,
          customerPhone: bookingData.phone || null,
          bookingDate: bookingData.date,
          bookingTime: bookingData.time,
          numberOfGuests: bookingData.guests,
          specialRequests: bookingData.requests || null
        })
      });

      const data = await response.json();

      if (data.success) {
        const successMessage = {
          id: Date.now(),
          text: `🎉 Booking confirmed! Your reservation for ${bookingData.guests} guests on ${bookingData.date} at ${bookingData.time} has been saved. We look forward to seeing you at Bella Italia!`,
          sender: 'bot'
        };
        setMessages(prev => [...prev, successMessage]);
        setBookingData(null); // Clear booking data
      } else {
        throw new Error(data.error || 'Booking failed');
      }
    } catch (error) {
      console.error('Booking error:', error);
      const errorMessage = {
        id: Date.now(),
        text: "Sorry, there was an error saving your booking. Please try again or call us at (555) 123-4567.",
        sender: 'bot'
      };
      setMessages(prev => [...prev, errorMessage]);
    } finally {
      setIsBooking(false);
    }
  };

  const handleKeyPress = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSendMessage();
    }
  };

  return (
    <div className="chatbot-container">
      <div className="chat-header">
        <h1>🍝 Bella Italia Restaurant</h1>
        <p>AI Booking Assistant</p>
      </div>

      <div className="messages-container">
        {messages.map((message) => (
          <div
            key={message.id}
            className={`message-wrapper ${message.sender}`}
          >
            <div className="message-bubble">
              <p className="message-text">{message.text}</p>
            </div>
          </div>
        ))}
        
        {isLoading && (
          <div className="message-wrapper bot">
            <div className="message-bubble">
              <p className="message-text">Typing...</p>
            </div>
          </div>
        )}

        {bookingData && (
          <div className="booking-confirmation">
            <div className="booking-details">
              <h3>📋 Ready to Confirm Booking</h3>
              <p><strong>Name:</strong> {bookingData.name}</p>
              <p><strong>Date:</strong> {bookingData.date}</p>
              <p><strong>Time:</strong> {bookingData.time}</p>
              <p><strong>Guests:</strong> {bookingData.guests}</p>
              {bookingData.email && <p><strong>Email:</strong> {bookingData.email}</p>}
              {bookingData.phone && <p><strong>Phone:</strong> {bookingData.phone}</p>}
              {bookingData.requests && <p><strong>Special Requests:</strong> {bookingData.requests}</p>}
            </div>
            <button 
              onClick={handleConfirmBooking}
              className="confirm-booking-button"
              disabled={isBooking}
            >
              {isBooking ? 'Confirming...' : '✓ Confirm Booking'}
            </button>
          </div>
        )}
        
        <div ref={messagesEndRef} />
      </div>

      <div className="input-container">
        <input
          type="text"
          value={inputText}
          onChange={(e) => setInputText(e.target.value)}
          onKeyPress={handleKeyPress}
          placeholder="Type your message... (e.g., 'I want a table for 4')"
          className="message-input"
          disabled={isLoading}
        />
        <button
          onClick={handleSendMessage}
          className="send-button"
          disabled={isLoading || inputText.trim() === ''}
        >
          Send 📤
        </button>
      </div>
    </div>
  );
}

export default ChatBot;