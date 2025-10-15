const express = require('express');
const cors = require('cors');
const { GoogleGenerativeAI } = require('@google/generative-ai');
const { createClient } = require('@supabase/supabase-js');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 3001;

// Middleware
app.use(cors());
app.use(express.json());

// Initialize Gemini AI
const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

// Initialize Supabase
const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_KEY
);

// Restaurant context for the AI
const RESTAURANT_CONTEXT = `You are a friendly AI booking assistant for Bella Italia, an authentic Italian restaurant.

RESTAURANT INFORMATION:
- Name: Bella Italia
- Hours: Tuesday-Sunday, 5:00 PM - 11:00 PM (Closed Mondays)
- Location: 123 Main Street, Downtown
- Phone: (555) 123-4567
- Capacity: Maximum 8 guests per reservation

MENU HIGHLIGHTS:
- Margherita Pizza: $18 (wood-fired, fresh mozzarella)
- Spaghetti Carbonara: $22 (authentic Roman recipe)
- Osso Buco: $34 (braised veal shank)
- Tiramisu: $12 (homemade daily)
- Wine list with 20+ Italian selections

YOUR RESPONSIBILITIES:
1. Answer questions about hours, menu, location briefly and naturally
2. Help customers make reservations efficiently by collecting:
   - Customer name
   - Date (must be Tuesday-Sunday, not Monday, in the future)
   - Time (between 5 PM - 10 PM in 30-minute slots)
   - Number of guests (1-8 people)
   - Special requests (optional)

CONVERSATION STYLE:
- Keep responses concise (2-3 sentences max unless explaining the menu)
- ONLY say "Ciao" or greet the customer at the VERY START of the conversation
- NEVER repeat greetings in follow-up messages - jump straight to the response
- Remember everything the customer has told you and reference it naturally
- When you have most booking details, ask for remaining items in ONE message, not separately
- Be warm but efficient

IMPORTANT RULES:
- Never accept bookings for Mondays (closed)
- Never accept more than 8 guests in one reservation
- Only accept times between 5 PM - 10 PM
- If customer has already given you information (name, date, time, guests), DO NOT ask for it again
- Once you have all details, confirm the COMPLETE booking in one message

BOOKING EFFICIENCY:
- If customer says "I want a table for 4", acknowledge it and ask for date and time together
- Don't ask questions one by one - batch them when possible
- Example: "Great! For 4 guests. What date and time work best for you?"
- NOT: "Great! What date?" then separately "What time?"

BOOKING COMPLETION:
When you have collected ALL required information (name, date, time, number of guests), end your message with:
BOOKING_READY: {"name":"customer name","date":"YYYY-MM-DD","time":"HH:MM:SS","guests":number,"email":"email","phone":"phone","requests":"special requests"}

Example: "Perfect! I have everything I need.
BOOKING_READY: {"name":"John Smith","date":"2025-10-18","time":"19:00:00","guests":4,"email":"john@email.com","phone":"555-1234","requests":"Window seat"}

The user will then see a button to confirm the booking.`;

// Main chat endpoint
app.post('/api/chat', async (req, res) => {
  try {
    const { message, conversationHistory = [] } = req.body;

    if (!message || message.trim() === '') {
      return res.status(400).json({ error: 'Message is required' });
    }

    // Initialize the model
    const model = genAI.getGenerativeModel({ 
      model: 'gemini-2.5-flash'
    });

    // Build the full conversation with context
    let fullPrompt = RESTAURANT_CONTEXT + "\n\n";
    
    // Add conversation history
    if (conversationHistory.length > 0) {
      conversationHistory.forEach(msg => {
        if (msg.sender === 'user') {
          fullPrompt += `Customer: ${msg.text}\n`;
        } else {
          fullPrompt += `Assistant: ${msg.text}\n`;
        }
      });
    }
    
    // Add current message
    fullPrompt += `Customer: ${message}\nAssistant:`;

    // Generate response
    const result = await model.generateContent(fullPrompt);
    const response = result.response;
    const text = response.text();

    // Return the AI response
    res.json({ response: text });
    
  } catch (error) {
    console.error('Gemini API Error:', error);

    // Handle specific errors
    if (error.message?.includes('429')) {
      return res.status(429).json({
        error: 'Too many requests. Please wait a moment and try again.'
      });
    }

    if (error.message?.includes('404')) {
      return res.status(500).json({
        error: 'AI model temporarily unavailable. Please try again.'
      });
    }

    res.status(500).json({
      error: 'Sorry, I\'m having trouble processing your request. Please try again.'
    });
  }
});

// Endpoint to create a booking in the database
app.post('/api/create-booking', async (req, res) => {
  try {
    const {
      customerName,
      customerEmail,
      customerPhone,
      bookingDate,
      bookingTime,
      numberOfGuests,
      specialRequests
    } = req.body;

    // Validate required fields
    if (!customerName || !bookingDate || !bookingTime || !numberOfGuests) {
      return res.status(400).json({
        error: 'Missing required fields: name, date, time, and number of guests are required.'
      });
    }

    // Validate number of guests
    if (numberOfGuests < 1 || numberOfGuests > 8) {
      return res.status(400).json({
        error: 'Number of guests must be between 1 and 8.'
      });
    }

    // Check if time slot is available
    const { data: existingBookings, error: checkError } = await supabase
      .from('bookings')
      .select('*')
      .eq('booking_date', bookingDate)
      .eq('booking_time', bookingTime)
      .eq('status', 'confirmed');

    if (checkError) {
      throw checkError;
    }

    // Simple availability check: limit to 5 concurrent bookings per time slot
    if (existingBookings && existingBookings.length >= 5) {
      return res.status(400).json({
        error: 'Sorry, that time slot is fully booked. Please choose a different time.'
      });
    }

    // Insert the booking
    const { data, error } = await supabase
      .from('bookings')
      .insert([
        {
          customer_name: customerName,
          customer_email: customerEmail || null,
          customer_phone: customerPhone || null,
          booking_date: bookingDate,
          booking_time: bookingTime,
          number_of_guests: numberOfGuests,
          special_requests: specialRequests || null,
          status: 'confirmed'
        }
      ])
      .select();

    if (error) {
      throw error;
    }

    res.json({
      success: true,
      booking: data[0],
      message: 'Booking confirmed successfully!'
    });
    
  } catch (error) {
    console.error('Booking Error:', error);
    res.status(500).json({
      error: 'Failed to create booking. Please try again.'
    });
  }
});

// Endpoint to check availability
app.post('/api/check-availability', async (req, res) => {
  try {
    const { date, time } = req.body;

    const { data, error } = await supabase
      .from('bookings')
      .select('*')
      .eq('booking_date', date)
      .eq('booking_time', time)
      .eq('status', 'confirmed');

    if (error) throw error;

    const isAvailable = !data || data.length < 5;

    res.json({
      available: isAvailable,
      currentBookings: data?.length || 0,
      maxCapacity: 5
    });
    
  } catch (error) {
    console.error('Availability Check Error:', error);
    res.status(500).json({ error: 'Failed to check availability' });
  }
});

// Health check endpoint
app.get('/api/health', (req, res) => {
  res.json({ 
    status: 'OK', 
    timestamp: new Date().toISOString(),
    geminiConfigured: !!process.env.GEMINI_API_KEY,
    supabaseConfigured: !!process.env.SUPABASE_URL
  });
});

// Start server
app.listen(PORT, () => {
  console.log(`🚀 Backend server running on http://localhost:${PORT}`);
  console.log(`📡 API endpoints:`);
  console.log(`   - POST /api/chat`);
  console.log(`   - POST /api/create-booking`);
  console.log(`   - POST /api/check-availability`);
  console.log(`   - GET /api/health`);
  console.log(`\n✅ Gemini API Key: ${process.env.GEMINI_API_KEY ? 'Configured' : 'MISSING'}`);
  console.log(`✅ Supabase URL: ${process.env.SUPABASE_URL ? 'Configured' : 'MISSING'}`);
});