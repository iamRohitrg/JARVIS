#!/usr/bin/env python3
"""
Jarvis AI Demo Script
This script demonstrates the capabilities of Jarvis AI without requiring voice input.
"""

import requests
import json
import datetime
import os
import subprocess
import pyautogui
import psutil
from config import DEEPSEEK_API_KEY, DEEPSEEK_API_URL, APPLICATIONS, SCREENSHOT_SETTINGS

class JarvisDemo:
    def __init__(self):
        self.api_key = DEEPSEEK_API_KEY
        self.api_url = DEEPSEEK_API_URL
    
    def print_header(self):
        """Print a nice header"""
        print("=" * 60)
        print("🤖 JARVIS AI ASSISTANT - DEMO MODE")
        print("=" * 60)
        print()
    
    def ask_ai(self, question):
        """Ask DeepSeek AI a question"""
        print(f"🤖 Asking AI: {question}")
        
        headers = {
            "Authorization": f"Bearer {self.api_key}",
            "Content-Type": "application/json"
        }
        
        data = {
            "model": "deepseek-chat",
            "messages": [
                {"role": "system", "content": "You are Jarvis, a helpful AI assistant. Provide concise and accurate answers."},
                {"role": "user", "content": question}
            ],
            "max_tokens": 300,
            "temperature": 0.7
        }
        
        try:
            response = requests.post(self.api_url, headers=headers, json=data, timeout=10)
            if response.status_code == 200:
                result = response.json()
                answer = result['choices'][0]['message']['content']
                print(f"💬 AI Response: {answer}")
                return answer
            else:
                print(f"❌ Error: {response.status_code} - {response.text}")
                return None
        except Exception as e:
            print(f"❌ Error connecting to DeepSeek API: {str(e)}")
            return None
    
    def get_system_info(self):
        """Get system information"""
        print("💻 Getting System Information...")
        
        cpu_percent = psutil.cpu_percent()
        memory = psutil.virtual_memory()
        disk = psutil.disk_usage('/')
        
        info = f"""
🖥️  System Information:
   CPU Usage: {cpu_percent}%
   Memory: {memory.percent}% used ({memory.used // (1024**3)}GB / {memory.total // (1024**3)}GB)
   Disk: {disk.percent}% used ({disk.used // (1024**3)}GB / {disk.total // (1024**3)}GB)
"""
        print(info)
        return info
    
    def get_time(self):
        """Get current time"""
        current_time = datetime.datetime.now().strftime("%I:%M %p on %A, %B %d, %Y")
        print(f"⏰ Current Time: {current_time}")
        return current_time
    
    def take_screenshot(self):
        """Take a screenshot"""
        print("📸 Taking Screenshot...")
        try:
            os.makedirs(SCREENSHOT_SETTINGS['save_directory'], exist_ok=True)
            
            screenshot = pyautogui.screenshot()
            filename = f"screenshot_{datetime.datetime.now().strftime('%Y%m%d_%H%M%S')}.{SCREENSHOT_SETTINGS['format']}"
            filepath = os.path.join(SCREENSHOT_SETTINGS['save_directory'], filename)
            screenshot.save(filepath)
            print(f"✅ Screenshot saved as: {filename}")
            return filepath
        except Exception as e:
            print(f"❌ Error taking screenshot: {str(e)}")
            return None
    
    def open_application(self, app_name):
        """Open specified application"""
        print(f"🚀 Opening {app_name}...")
        if app_name in APPLICATIONS:
            try:
                subprocess.Popen(APPLICATIONS[app_name])
                print(f"✅ Successfully opened {app_name}")
                return True
            except Exception as e:
                print(f"❌ Could not open {app_name}: {str(e)}")
                return False
        else:
            print(f"❌ Unknown application: {app_name}")
            return False
    
    def run_demo(self):
        """Run the complete demo"""
        self.print_header()
        
        print("🎯 Demo Features:")
        print("1. AI Question Answering")
        print("2. System Information")
        print("3. Time and Date")
        print("4. Screenshot Capture")
        print("5. Application Launch")
        print()
        
        # Demo 1: AI Question
        print("-" * 40)
        self.ask_ai("Tell me a short joke")
        print()
        
        # Demo 2: System Info
        print("-" * 40)
        self.get_system_info()
        
        # Demo 3: Time
        print("-" * 40)
        self.get_time()
        print()
        
        # Demo 4: Screenshot
        print("-" * 40)
        self.take_screenshot()
        print()
        
        # Demo 5: Application Launch
        print("-" * 40)
        print("🚀 Available Applications:")
        for app_name in APPLICATIONS.keys():
            print(f"   • {app_name}")
        print()
        
        # Try to open notepad
        self.open_application('notepad')
        print()
        
        # Demo 6: More AI Questions
        print("-" * 40)
        self.ask_ai("What's the weather like today?")
        print()
        
        self.ask_ai("How do I make a cup of coffee?")
        print()
        
        print("=" * 60)
        print("🎉 Demo completed! To use voice control, run:")
        print("   python jarvis_enhanced.py")
        print("=" * 60)

if __name__ == "__main__":
    demo = JarvisDemo()
    demo.run_demo()



