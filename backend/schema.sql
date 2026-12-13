CREATE DATABASE IF NOT EXISTS innings_iq;
USE innings_iq;

CREATE TABLE IF NOT EXISTS grounds (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  city VARCHAR(80) NOT NULL,
  pitch_type VARCHAR(60) DEFAULT 'Balanced'
);

CREATE TABLE IF NOT EXISTS teams (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(100) NOT NULL UNIQUE,
  short_name VARCHAR(10) NOT NULL
);

CREATE TABLE IF NOT EXISTS players (
  id INT AUTO_INCREMENT PRIMARY KEY,
  team_id INT NOT NULL,
  full_name VARCHAR(100) NOT NULL,
  role VARCHAR(40) DEFAULT 'All-Rounder',
  FOREIGN KEY (team_id) REFERENCES teams(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS matches (
  id INT AUTO_INCREMENT PRIMARY KEY,
  title VARCHAR(150) NOT NULL,
  ground_id INT,
  team_a_id INT NOT NULL,
  team_b_id INT NOT NULL,
  overs_limit INT NOT NULL DEFAULT 20,
  status ENUM('SCHEDULED', 'LIVE', 'COMPLETED') DEFAULT 'SCHEDULED',
  scheduled_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (ground_id) REFERENCES grounds(id) ON DELETE SET NULL,
  FOREIGN KEY (team_a_id) REFERENCES teams(id),
  FOREIGN KEY (team_b_id) REFERENCES teams(id)
);

CREATE TABLE IF NOT EXISTS innings (
  id INT AUTO_INCREMENT PRIMARY KEY,
  match_id INT NOT NULL,
  innings_number TINYINT NOT NULL,
  batting_team_id INT NOT NULL,
  bowling_team_id INT NOT NULL,
  total_runs INT NOT NULL DEFAULT 0,
  wickets INT NOT NULL DEFAULT 0,
  legal_balls INT NOT NULL DEFAULT 0,
  target_runs INT NULL,
  is_completed BOOLEAN NOT NULL DEFAULT FALSE,
  FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE,
  FOREIGN KEY (batting_team_id) REFERENCES teams(id),
  FOREIGN KEY (bowling_team_id) REFERENCES teams(id)
);

CREATE TABLE IF NOT EXISTS deliveries (
  id INT AUTO_INCREMENT PRIMARY KEY,
  innings_id INT NOT NULL,
  over_number INT NOT NULL,
  ball_in_over INT NOT NULL,
  striker_id INT NOT NULL,
  non_striker_id INT NOT NULL,
  bowler_id INT NOT NULL,
  runs_off_bat INT NOT NULL DEFAULT 0,
  extra_type ENUM('NONE', 'WIDE', 'NO_BALL', 'BYE', 'LEG_BYE') NOT NULL DEFAULT 'NONE',
  extra_runs INT NOT NULL DEFAULT 0,
  is_wicket BOOLEAN NOT NULL DEFAULT FALSE,
  wicket_type VARCHAR(40) NULL,
  dismissed_player_id INT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (innings_id) REFERENCES innings(id) ON DELETE CASCADE,
  FOREIGN KEY (striker_id) REFERENCES players(id),
  FOREIGN KEY (non_striker_id) REFERENCES players(id),
  FOREIGN KEY (bowler_id) REFERENCES players(id)
);

CREATE TABLE IF NOT EXISTS player_career_stats (
  player_id INT PRIMARY KEY,
  runs_scored INT NOT NULL DEFAULT 0,
  balls_faced INT NOT NULL DEFAULT 0,
  fours INT NOT NULL DEFAULT 0,
  sixes INT NOT NULL DEFAULT 0,
  balls_bowled INT NOT NULL DEFAULT 0,
  runs_conceded INT NOT NULL DEFAULT 0,
  wickets_taken INT NOT NULL DEFAULT 0,
  FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE CASCADE
);

INSERT INTO grounds (name, city, pitch_type) VALUES
  ('LNCT Main Cricket Ground', 'Bhopal', 'Batting Friendly'),
  ('TT Nagar Stadium', 'Bhopal', 'Balanced');

INSERT INTO teams (name, short_name) VALUES
  ('CSE Strikers', 'CSE'),
  ('ECE Titans', 'ECE');

INSERT INTO players (team_id, full_name, role) VALUES
  (1, 'Aarav Sharma', 'Batter'),
  (1, 'Rohan Verma', 'Batter'),
  (1, 'Kabir Patel', 'All-Rounder'),
  (1, 'Vivaan Joshi', 'Bowler'),
  (2, 'Aditya Nair', 'Batter'),
  (2, 'Devansh Gupta', 'Batter'),
  (2, 'Siddharth Rao', 'All-Rounder'),
  (2, 'Karan Malhotra', 'Bowler');

INSERT INTO player_career_stats (player_id)
SELECT id FROM players;

INSERT INTO matches (title, ground_id, team_a_id, team_b_id, overs_limit, status) VALUES
  ('Inter-College T20 Cup - Match 1', 1, 1, 2, 20, 'SCHEDULED');