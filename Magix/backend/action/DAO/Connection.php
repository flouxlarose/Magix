<?php
    require_once("constants.php");

    class Connection {
        private static $connection;

        public static function getConnection() {
            if(empty(self::$connection)) {
                self::$connection = new PDO(DB_HOST . ";dbname=" . DB_NAME, DB_USER, DB_PASS);
                self::$connection->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
                self::$connection->setAttribute(PDO::ATTR_EMULATE_PREPARES, false);
            }
            return self::$connection;
        }
    }