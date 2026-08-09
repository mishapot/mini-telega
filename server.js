const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
app.use(express.static(__dirname));

app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'index.html'));
});

const server = http.createServer(app);
const io = new Server(server);

let users = new Map();
let chats = new Map();
let userChats = new Map();

io.on('connection', (socket) => {
    console.log('✅ Подключен');

    socket.on('register', ({ phone, name }) => {
        users.set(phone, { id: socket.id, phone, name });
        socket.phoneNumber = phone;
        console.log(`👤 ${name} (${phone}) зарегистрирован`);
        
        const allUsers = Array.from(users.entries())
            .filter(([p]) => p !== phone)
            .map(([p, u]) => ({ phone: p, name: u.name }));
        socket.emit('users_list', allUsers);
        
        const myChats = userChats.get(phone) || [];
        socket.emit('my_chats', myChats.map(id => chats.get(id)).filter(Boolean));
    });

    socket.on('search', (query) => {
        const results = Array.from(users.entries())
            .filter(([phone, u]) => phone.includes(query) && phone !== socket.phoneNumber)
            .map(([phone, u]) => ({ phone, name: u.name }));
        socket.emit('search_results', results);
    });

    socket.on('create_private_chat', (targetPhone) => {
        const chatId = [socket.phoneNumber, targetPhone].sort().join('_private');
        if (!chats.has(chatId)) {
            chats.set(chatId, {
                id: chatId,
                type: 'private',
                members: [socket.phoneNumber, targetPhone],
                messages: []
            });
        }
        [socket.phoneNumber, targetPhone].forEach(phone => {
            if (!userChats.has(phone)) userChats.set(phone, []);
            if (!userChats.get(phone).includes(chatId)) {
                userChats.get(phone).push(chatId);
            }
        });
        socket.emit('chat_created', chats.get(chatId));
        const targetUser = users.get(targetPhone);
        if (targetUser) {
            io.to(targetUser.id).emit('chat_created', chats.get(chatId));
        }
    });

    socket.on('create_group', ({ name, members }) => {
        const chatId = 'group_' + Date.now();
        const allMembers = [socket.phoneNumber, ...members];
        chats.set(chatId, {
            id: chatId,
            type: 'group',
            name,
            members: allMembers,
            messages: [],
            admin: socket.phoneNumber
        });
        allMembers.forEach(phone => {
            if (!userChats.has(phone)) userChats.set(phone, []);
            userChats.get(phone).push(chatId);
            const user = users.get(phone);
            if (user) {
                io.to(user.id).emit('chat_created', chats.get(chatId));
            }
        });
        socket.emit('chat_created', chats.get(chatId));
    });

    socket.on('create_channel', ({ name }) => {
        const chatId = 'channel_' + Date.now();
        chats.set(chatId, {
            id: chatId,
            type: 'channel',
            name,
            members: [socket.phoneNumber],
            messages: [],
            admin: socket.phoneNumber
        });
        if (!userChats.has(socket.phoneNumber)) userChats.set(socket.phoneNumber, []);
        userChats.get(socket.phoneNumber).push(chatId);
        socket.emit('chat_created', chats.get(chatId));
    });

    socket.on('subscribe_channel', (channelId) => {
        const channel = chats.get(channelId);
        if (channel && !channel.members.includes(socket.phoneNumber)) {
            channel.members.push(socket.phoneNumber);
            if (!userChats.has(socket.phoneNumber)) userChats.set(socket.phoneNumber, []);
            userChats.get(socket.phoneNumber).push(channelId);
            socket.emit('chat_created', channel);
        }
    });

    socket.on('open_chat', (chatId) => {
        socket.currentChat = chatId;
        const chat = chats.get(chatId);
        if (chat) {
            socket.emit('chat_history', chat.messages);
        }
    });

    socket.on('send_message', ({ chatId, text }) => {
        const chat = chats.get(chatId);
        if (!chat) return;
        if (chat.type === 'channel' && chat.admin !== socket.phoneNumber) {
            return socket.emit('error', 'Только админ может писать в канал');
        }
        const msg = {
            id: Date.now(),
            sender: socket.phoneNumber,
            senderName: users.get(socket.phoneNumber)?.name || 'Аноним',
            text,
            time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        };
        chat.messages.push(msg);
        if (chat.messages.length > 500) chat.messages = chat.messages.slice(-500);
        chat.members.forEach(phone => {
            const user = users.get(phone);
            if (user) {
                io.to(user.id).emit('new_message', { chatId, message: msg });
            }
        });
    });

    socket.on('disconnect', () => {
        console.log('❌ Отключен');
        if (socket.phoneNumber) {
            users.delete(socket.phoneNumber);
        }
    });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => {
    console.log('\n🚀 Mini-Telegram запущен!');
    console.log('📱 http://localhost:3000\n');
});