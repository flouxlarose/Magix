<?php
    require_once("action/DAO/Connection.php");

    class HistoricDAO {
        public static function getHistory() {
            $historic = [];

            $connection = Connection::getConnection();
            $statement = $connection->prepare("SELECT   id, 
                                                        player_1, 
                                                        player_2, 
                                                        winner, 
                                                        TO_CHAR(played_at, 'YYYY-MM-DD HH24:MI:SS') AS played_at 
                                                    FROM game_history 
                                                    ORDER BY played_at DESC");
            $statement->execute();

            while($row = $statement->fetch()){
                $historic[] = [
                    "id" => $row["id"],
                    "player_1" => $row["player_1"],
                    "player_2" => $row["player_2"],
                    "winner" => $row["winner"],
                    "played_at" => $row["played_at"],
                ];
            }
            return $historic;
        }

        public static function addGame($player1, $player2, $winner) {
            $connection = Connection::getConnection();
            $statement = $connection->prepare("INSERT INTO game_history (player_1, player_2, winner) VALUES (?, ?, ?)");
            $statement->bindParam(1, $player1);
            $statement->bindParam(2, $player2);
            $statement->bindParam(3, $winner);
            return $statement->execute();
        }

        public static function clearHistory() {
            $connection = Connection::getConnection();
            $statement = $connection->prepare("TRUNCATE TABLE game_history RESTART IDENTITY");
            return $statement->execute();
        }
    }