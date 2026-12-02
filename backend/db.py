
import mysql.connector
import os
from pathlib import Path
from dotenv import load_dotenv

# Load .env from backend folder
env_path = Path(__file__).resolve().parent / ".env"
load_dotenv(env_path, override=True)


def get_db_connection():
    connection = mysql.connector.connect(
        host=os.getenv("DB_HOST", "127.0.0.1"),
        user=os.getenv("DB_USER"),
        password=os.getenv("DB_PASSWORD", ""),
        database=os.getenv("DB_NAME", "todo_app"),
        port=int(os.getenv("DB_PORT", "3306")),
        connection_timeout=5,
        use_pure=True
    )

    return connection
