print("TEST FILE STARTED")

from db import get_db_connection

print("DB IMPORT SUCCESSFUL")

try:
    print("CONNECTING TO MYSQL...")
    connection = get_db_connection()
    print("MYSQL CONNECTION SUCCESSFUL")
    connection.close()

except Exception as e:
    print("MYSQL CONNECTION FAILED")
    print("ERROR:", repr(e))

print("TEST FILE FINISHED")